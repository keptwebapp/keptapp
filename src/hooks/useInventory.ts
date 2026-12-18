import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import type { ItemWithStock, Movement } from '../types';
import { calculateStock } from '../utils/stock';

export function useInventory() {
  const data = useLiveQuery(async () => {
    const items = await db.items.orderBy('updatedAt').reverse().toArray();
    const active = items.filter((i) => i.archivedAt === null);
    const archived = items.filter((i) => i.archivedAt !== null);
    const movements = await db.movements.toArray();
    const totals = new Map<string, number>();
    for (const m of movements) {
      totals.set(m.itemId, (totals.get(m.itemId) ?? 0) + m.delta);
    }
    const withStock: ItemWithStock[] = active.map((item) => ({
      ...item,
      stock: totals.get(item.id) ?? 0,
    }));
    const archivedWithStock: ItemWithStock[] = archived.map((item) => ({
      ...item,
      stock: totals.get(item.id) ?? 0,
    }));
    return { items: withStock, archivedItems: archivedWithStock };
  }, []);

  return {
    items: data?.items ?? [],
    archivedItems: data?.archivedItems ?? [],
    loading: data === undefined,
  };
}

export function useItem(itemId: string | null) {
  return useLiveQuery(async () => {
    if (!itemId) return null;
    const item = await db.items.get(itemId);
    if (!item) return null;
    const movements = await db.movements.where('itemId').equals(itemId).toArray();
    const stock = calculateStock(movements);
    // Sort newest first by occurredAt then createdAt
    movements.sort((a, b) => {
      const t = b.occurredAt.localeCompare(a.occurredAt);
      if (t !== 0) return t;
      return b.createdAt.localeCompare(a.createdAt);
    });
    return { item: { ...item, stock } as ItemWithStock, movements: movements as Movement[] };
  }, [itemId]);
}

export function useActiveItemCount() {
  const count = useLiveQuery(async () => {
    return db.items.filter((i) => i.archivedAt === null).count();
  }, []);
  return count ?? 0;
}

export function useRecentMovements(limit = 8) {
  return useLiveQuery(async () => {
    const movements = await db.movements.orderBy('occurredAt').reverse().limit(limit).toArray();
    const itemIds = [...new Set(movements.map((m) => m.itemId))];
    const items = await Promise.all(itemIds.map((id) => db.items.get(id)));
    const itemMap = new Map(items.filter(Boolean).map((i) => [i!.id, i!]));
    return movements.map((m) => ({
      ...m,
      itemName: itemMap.get(m.itemId)?.name ?? 'Unknown item',
      unit: itemMap.get(m.itemId)?.unit ?? '',
    }));
  }, [limit]) ?? [];
}

export function useWeeklySummary() {
  return useLiveQuery(async () => {
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const movements = await db.movements.where('occurredAt').above(since).toArray();
    let sold = 0;
    let restocked = 0;
    for (const m of movements) {
      if (m.reason === 'sale') sold += Math.abs(m.delta);
      if (m.reason === 'restock' || m.reason === 'return') restocked += Math.abs(m.delta);
    }
    return { sold, restocked, total: movements.length };
  }, []) ?? { sold: 0, restocked: 0, total: 0 };
}
