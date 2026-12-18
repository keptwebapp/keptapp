export type MovementReason =
  | 'opening'
  | 'restock'
  | 'sale'
  | 'spoilage'
  | 'return'
  | 'adjustment';

export interface Item {
  id: string;
  name: string;
  unit: string;
  lowStockAt: number | null;
  archivedAt: string | null; // ISO string
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
  realmId: string | null;
}

export interface Movement {
  id: string;
  itemId: string;
  delta: number;
  reason: MovementReason;
  note: string | null;
  occurredAt: string; // ISO string
  createdAt: string; // ISO string
  actorId: string | null;
  reversalOf: string | null;
  realmId: string | null;
}

export interface ItemWithStock extends Item {
  stock: number;
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'negative';

export const FREE_ACTIVE_ITEM_LIMIT = 999999; // Beta: unlimited for now

export const MOVEMENT_LABELS: Record<MovementReason, string> = {
  opening: 'Opening stock',
  restock: 'Restock',
  sale: 'Sale',
  spoilage: 'Spoilage',
  return: 'Return',
  adjustment: 'Adjustment',
};

export const UNIT_PRESETS = ['pcs', 'packs', 'bottles', 'boxes', 'bags', 'kg', 'g', 'L', 'mL', 'sets'];
