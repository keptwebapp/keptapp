import { db } from '../db/database';
import type { Item, ItemWithStock, Movement, MovementReason } from '../types';
import { FREE_ACTIVE_ITEM_LIMIT } from '../types';
import { calculateStock } from '../utils/stock';
import { newId, nowIso } from '../utils/helpers';
import { normalizeName, validateItemName, validateUnit } from '../utils/validation';

export interface AddItemInput {
  name: string;
  unit: string;
  initialQty: number;
  lowStockAt: number | null;
}

export interface UpdateItemInput {
  name: string;
  unit: string;
  lowStockAt: number | null;
}

export interface RecordMovementInput {
  itemId: string;
  delta: number;
  reason: MovementReason;
  note?: string | null;
  occurredAt?: string;
  reversalOf?: string | null;
}

export class InventoryError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'InventoryError';
  }
}

function assertReason(reason: string): asserts reason is MovementReason {
  const allowed: MovementReason[] = ['opening', 'restock', 'sale', 'spoilage', 'return', 'adjustment'];
  if (!allowed.includes(reason as MovementReason)) {
    throw new InventoryError('INVALID_REASON', 'Something went wrong. Please try again.');
  }
}

function assertInteger(n: number, field: string): void {
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw new InventoryError('INVALID_NUMBER', `Please use a whole number for ${field.toLowerCase()}.`);
  }
}

export async function countActiveItems(): Promise<number> {
  // archivedAt is null for active items
  return db.items.filter((i) => i.archivedAt === null).count();
}

export async function addItem(input: AddItemInput): Promise<Item> {
  const name = normalizeName(input.name);
  const unit = normalizeName(input.unit);
  const nameErr = validateItemName(name);
  if (nameErr) throw new InventoryError('INVALID_NAME', 'nameErr');
  const unitErr = validateUnit(unit);
  if (unitErr) throw new InventoryError('INVALID_UNIT', 'unitErr');

  assertInteger(input.initialQty, 'Starting quantity');
  if (input.initialQty < 0) {
    throw new InventoryError('INVALID_QTY', "Starting quantity can't be negative.");
  }
  if (input.lowStockAt !== null) {
    assertInteger(input.lowStockAt, 'Low-stock threshold');
    if (input.lowStockAt < 0) {
      throw new InventoryError('INVALID_THRESHOLD', "Low-stock alert can't be negative.");
    }
  }

  const now = nowIso();
  const item: Item = {
    id: newId(),
    name,
    unit,
    lowStockAt: input.lowStockAt,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    realmId: null,
  };

  const opening: Movement = {
    id: newId(),
    itemId: item.id,
    delta: input.initialQty,
    reason: 'opening',
    note: null,
    occurredAt: now,
    createdAt: now,
    actorId: null,
    reversalOf: null,
    realmId: null,
  };

  await db.transaction('rw', db.items, db.movements, async () => {
    const activeCount = await db.items.filter((i) => i.archivedAt === null).count();
    if (activeCount >= FREE_ACTIVE_ITEM_LIMIT) {
      throw new InventoryError(
        'PLAN_LIMIT',
        `You’ve reached the ${FREE_ACTIVE_ITEM_LIMIT}-item limit. Hide an old item to add a new one.`,
      );
    }

    // Prevent confusing duplicate names among active items (case-insensitive).
    const duplicate = await db.items
      .filter((i) => i.archivedAt === null && i.name.toLowerCase() === name.toLowerCase())
      .first();
    if (duplicate) {
      throw new InventoryError('DUPLICATE_NAME', `You already have "${duplicate.name}" on your list.`);
    }

    await db.items.add(item);
    // Always create an opening movement record, even when initialQty is 0, so the ledger is explicit.
    await db.movements.add(opening);
  });

  return item;
}

export async function updateItem(itemId: string, input: UpdateItemInput): Promise<void> {
  const name = normalizeName(input.name);
  const unit = normalizeName(input.unit);
  const nameErr = validateItemName(name);
  if (nameErr) throw new InventoryError('INVALID_NAME', 'nameErr');
  const unitErr = validateUnit(unit);
  if (unitErr) throw new InventoryError('INVALID_UNIT', 'unitErr');
  if (input.lowStockAt !== null) {
    assertInteger(input.lowStockAt, 'Low-stock threshold');
    if (input.lowStockAt < 0) throw new InventoryError('INVALID_THRESHOLD', "Low-stock alert can't be negative.");
  }

  await db.transaction('rw', db.items, async () => {
    const existing = await db.items.get(itemId);
    if (!existing) throw new InventoryError('NOT_FOUND', 'Item not found.');

    const duplicate = await db.items
      .filter((i) => i.id !== itemId && i.archivedAt === null && i.name.toLowerCase() === name.toLowerCase())
      .first();
    if (duplicate) {
      throw new InventoryError('DUPLICATE_NAME', `You already have "${duplicate.name}" on your list.`);
    }

    await db.items.update(itemId, {
      name,
      unit,
      lowStockAt: input.lowStockAt,
      updatedAt: nowIso(),
    });
  });
}

export async function archiveItem(itemId: string): Promise<void> {
  await db.transaction('rw', db.items, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new InventoryError('NOT_FOUND', 'Item not found.');
    if (item.archivedAt) return;
    await db.items.update(itemId, { archivedAt: nowIso(), updatedAt: nowIso() });
  });
}

export async function unarchiveItem(itemId: string): Promise<void> {
  await db.transaction('rw', db.items, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new InventoryError('NOT_FOUND', 'Item not found.');
    if (!item.archivedAt) return;
    const activeCount = await db.items.filter((i) => i.archivedAt === null).count();
    if (activeCount >= FREE_ACTIVE_ITEM_LIMIT) {
      throw new InventoryError(
        'PLAN_LIMIT',
        `You’ve reached the ${FREE_ACTIVE_ITEM_LIMIT}-item limit. Hide another item first.`,
      );
    }
    await db.items.update(itemId, { archivedAt: null, updatedAt: nowIso() });
  });
}

export async function recordMovement(input: RecordMovementInput): Promise<Movement> {
  assertReason(input.reason);
  assertInteger(input.delta, 'Quantity');
  if (input.delta === 0) {
    throw new InventoryError('INVALID_DELTA', 'Please enter a quantity.');
  }

  // Enforce sign conventions for common reasons (adjustment may be either).
  if (input.reason === 'sale' || input.reason === 'spoilage') {
    if (input.delta > 0) throw new InventoryError('INVALID_DELTA', 'Please check the quantity.');
  }
  if (input.reason === 'restock' || input.reason === 'opening' || input.reason === 'return') {
    if (input.delta < 0) throw new InventoryError('INVALID_DELTA', 'Please check the quantity.');
  }

  const note = input.note?.trim() ? input.note.trim().slice(0, 200) : null;
  const occurredAt = input.occurredAt ?? nowIso();
  const now = nowIso();

  const movement: Movement = {
    id: newId(),
    itemId: input.itemId,
    delta: input.delta,
    reason: input.reason,
    note,
    occurredAt,
    createdAt: now,
    actorId: null,
    reversalOf: input.reversalOf ?? null,
    realmId: null,
  };

  await db.transaction('rw', db.items, db.movements, async () => {
    const item = await db.items.get(input.itemId);
    if (!item) throw new InventoryError('NOT_FOUND', 'Item not found.');
    if (item.archivedAt) {
      throw new InventoryError('ARCHIVED', 'Restore this item first before adding changes.');
    }
    await db.movements.add(movement);
    await db.items.update(input.itemId, { updatedAt: now });
  });

  return movement;
}

export async function recordQuickSale(itemId: string, qty = 1): Promise<Movement> {
  assertInteger(qty, 'Quantity');
  if (qty <= 0) throw new InventoryError('INVALID_QTY', 'Enter a number bigger than 0.');
  return recordMovement({ itemId, delta: -Math.abs(qty), reason: 'sale' });
}

export async function recordQuickRestock(itemId: string, qty = 1): Promise<Movement> {
  assertInteger(qty, 'Quantity');
  if (qty <= 0) throw new InventoryError('INVALID_QTY', 'Enter a number bigger than 0.');
  return recordMovement({ itemId, delta: Math.abs(qty), reason: 'restock' });
}

export async function undoMovement(movementId: string): Promise<Movement> {
  return db.transaction('rw', db.items, db.movements, async () => {
    const original = await db.movements.get(movementId);
    if (!original) throw new InventoryError('NOT_FOUND', 'This record was not found.');

    // Prevent double-undo by checking if a reversal already exists.
    const existingReversal = await db.movements.filter((m) => m.reversalOf === movementId).first();
    if (existingReversal) {
      throw new InventoryError('ALREADY_UNDONE', 'This was already undone.');
    }

    // Don't allow undoing a reversal record directly (keeps history easy to understand).
    if (original.reversalOf) {
      throw new InventoryError('IS_REVERSAL', 'This is already a correction. Add a new adjustment if needed.');
    }

    const item = await db.items.get(original.itemId);
    if (!item) throw new InventoryError('NOT_FOUND', 'Item not found.');
    if (item.archivedAt) throw new InventoryError('ARCHIVED', 'Restore this item first.');

    const now = nowIso();
    const reversal: Movement = {
      id: newId(),
      itemId: original.itemId,
      delta: -original.delta,
      reason: 'adjustment',
      note: `Correction: undo ${original.reason} (${original.delta > 0 ? '+' : ''}${original.delta})`,
      occurredAt: now,
      createdAt: now,
      actorId: null,
      reversalOf: original.id,
      realmId: null,
    };

    await db.movements.add(reversal);
    await db.items.update(original.itemId, { updatedAt: now });
    return reversal;
  });
}

export async function getItemWithStock(itemId: string): Promise<ItemWithStock | undefined> {
  const item = await db.items.get(itemId);
  if (!item) return undefined;
  const movements = await db.movements.where('itemId').equals(itemId).toArray();
  return { ...item, stock: calculateStock(movements) };
}

export async function getAllItemsWithStock(includeArchived = false): Promise<ItemWithStock[]> {
  const items = await db.items.toArray();
  const filtered = includeArchived ? items : items.filter((i) => i.archivedAt === null);
  const movements = await db.movements.toArray();
  const totals = new Map<string, number>();
  for (const m of movements) {
    totals.set(m.itemId, (totals.get(m.itemId) ?? 0) + m.delta);
  }
  return filtered.map((item) => ({ ...item, stock: totals.get(item.id) ?? 0 }));
}

export interface BatchMovementInput {
  itemId: string;
  reason: MovementReason;
  qty: number;
  note?: string | null;
}

export async function recordBatchMovements(inputs: BatchMovementInput[]): Promise<Movement[]> {
  if (inputs.length === 0) {
    throw new InventoryError('EMPTY_BATCH', 'Add at least one item first.');
  }

  const cleaned = inputs.map((input) => {
    assertReason(input.reason);
    assertInteger(input.qty, 'Quantity');
    if (input.qty <= 0) throw new InventoryError('INVALID_QTY', 'Enter a quantity bigger than 0.');
    let delta = input.qty;
    if (input.reason === 'sale' || input.reason === 'spoilage') delta = -Math.abs(input.qty);
    if (input.reason === 'restock' || input.reason === 'return' || input.reason === 'opening') delta = Math.abs(input.qty);
    if (input.reason === 'adjustment') delta = input.qty; // caller gives signed qty
    const note = input.note?.trim() ? input.note.trim().slice(0, 200) : null;
    return { itemId: input.itemId, reason: input.reason, delta, note };
  });

  const now = nowIso();
  const movements: Movement[] = cleaned.map((c) => ({
    id: newId(),
    itemId: c.itemId,
    delta: c.delta,
    reason: c.reason,
    note: c.note,
    occurredAt: now,
    createdAt: now,
    actorId: null,
    reversalOf: null,
    realmId: null,
  }));

  await db.transaction('rw', db.items, db.movements, async () => {
    for (const m of movements) {
      const item = await db.items.get(m.itemId);
      if (!item) throw new InventoryError('NOT_FOUND', 'One of the items was not found.');
      if (item.archivedAt) throw new InventoryError('ARCHIVED', `"${item.name}" is hidden. Restore it first.`);
    }
    await db.movements.bulkAdd(movements);
    for (const m of movements) {
      await db.items.update(m.itemId, { updatedAt: now });
    }
  });

  return movements;
}

export async function recordStockCount(itemId: string, countedStock: number, note?: string | null): Promise<Movement | null> {
  assertInteger(countedStock, 'Counted stock');
  if (countedStock < 0) throw new InventoryError('INVALID_QTY', "Counted stock can't be negative.");

  return db.transaction('rw', db.items, db.movements, async () => {
    const item = await db.items.get(itemId);
    if (!item) throw new InventoryError('NOT_FOUND', 'Item not found.');
    if (item.archivedAt) throw new InventoryError('ARCHIVED', 'Restore this item first before counting stock.');

    const movements = await db.movements.where('itemId').equals(itemId).toArray();
    const current = calculateStock(movements);
    const diff = countedStock - current;
    if (diff === 0) return null;

    const now = nowIso();
    const movement: Movement = {
      id: newId(),
      itemId,
      delta: diff,
      reason: 'adjustment',
      note: (note?.trim() ? note.trim().slice(0, 160) + ' · ' : '') + `Stock count: ${current} → ${countedStock}`,
      occurredAt: now,
      createdAt: now,
      actorId: null,
      reversalOf: null,
      realmId: null,
    };

    await db.movements.add(movement);
    await db.items.update(itemId, { updatedAt: now });
    return movement;
  });
}

export interface ImportItemInput {
  name: string;
  unit: string;
  stock: number;
  lowStockAt: number | null;
}

export async function importItems(inputs: ImportItemInput[]): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;
  for (const input of inputs) {
    const name = normalizeName(input.name || '');
    const unit = normalizeName(input.unit || 'pcs') || 'pcs';
    const stock = Number.isFinite(input.stock) ? Math.max(0, Math.floor(input.stock)) : 0;
    const lowStockAt = input.lowStockAt === null || input.lowStockAt === undefined || !Number.isFinite(input.lowStockAt)
      ? null
      : Math.max(0, Math.floor(input.lowStockAt));
    if (!name) { skipped++; continue; }
    try {
      await addItem({ name, unit, initialQty: stock, lowStockAt });
      created++;
    } catch (e) {
      if (e instanceof InventoryError && (e.code === 'DUPLICATE_NAME' || e.code === 'PLAN_LIMIT')) {
        skipped++;
        if (e.code === 'PLAN_LIMIT') break;
      } else {
        skipped++;
      }
    }
  }
  return { created, skipped };
}

export interface BackupPayload {
  items: Item[];
  movements: Movement[];
}

export async function restoreBackup(payload: BackupPayload): Promise<void> {
  if (!payload || !Array.isArray(payload.items) || !Array.isArray(payload.movements)) {
    throw new InventoryError('INVALID_BACKUP', 'This backup file is not valid.');
  }

  const items = payload.items;
  const movements = payload.movements;
  const itemIds = new Set<string>();

  for (const it of items) {
    if (!it || typeof it.id !== 'string' || typeof it.name !== 'string' || typeof it.unit !== 'string') {
      throw new InventoryError('INVALID_BACKUP', 'This backup file is missing item details.');
    }
    itemIds.add(it.id);
  }
  for (const m of movements) {
    if (!m || typeof m.id !== 'string' || typeof m.itemId !== 'string' || typeof m.delta !== 'number' || typeof m.reason !== 'string') {
      throw new InventoryError('INVALID_BACKUP', 'This backup file is missing movement details.');
    }
    if (!itemIds.has(m.itemId)) {
      throw new InventoryError('INVALID_BACKUP', 'This backup file has movements that do not match items.');
    }
  }

  await db.transaction('rw', db.items, db.movements, async () => {
    await db.movements.clear();
    await db.items.clear();
    if (items.length > 0) await db.items.bulkAdd(items);
    if (movements.length > 0) await db.movements.bulkAdd(movements);
  });
}

export async function addSampleItems(): Promise<void> {
  const existing = await countActiveItems();
  if (existing > 0) {
    throw new InventoryError('NOT_EMPTY', 'Sample items can only be added when your inventory is empty.');
  }

  const samples: Array<{ name: string; unit: string; initialQty: number; lowStockAt: number; sales: number }> = [
    { name: 'Iced Coffee Bottle', unit: 'bottles', initialQty: 24, lowStockAt: 6, sales: 3 },
    { name: 'Chocolate Chip Cookies', unit: 'packs', initialQty: 12, lowStockAt: 5, sales: 2 },
    { name: 'Banana Bread', unit: 'pcs', initialQty: 8, lowStockAt: 3, sales: 1 },
  ];

  for (const s of samples) {
    const item = await addItem({ name: s.name, unit: s.unit, initialQty: s.initialQty, lowStockAt: s.lowStockAt });
    for (let i = 0; i < s.sales; i++) {
      await recordQuickSale(item.id, 1);
    }
  }
}
