import type { Movement } from '../types';

export function calculateStock(movements: Pick<Movement, 'delta'>[]): number {
  let total = 0;
  for (const m of movements) {
    total += m.delta;
  }
  return total;
}

export function formatStock(stock: number): string {
  // Avoid floating point display weirdness; quantities are expected to be integers but handle decimals safely.
  if (Number.isInteger(stock)) return String(stock);
  return String(Number(stock.toFixed(4)));
}

export function getStockStatus(stock: number, lowStockAt: number | null): 'in_stock' | 'low_stock' | 'out_of_stock' | 'negative' {
  if (stock < 0) return 'negative';
  if (stock === 0) return 'out_of_stock';
  if (lowStockAt !== null && stock <= lowStockAt) return 'low_stock';
  return 'in_stock';
}
