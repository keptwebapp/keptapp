import type { Movement } from '../types';

export interface ItemInsights {
  soldLast7Days: number;
  soldLast30Days: number;
  avgDailySales30: number;
  daysOfCover: number | null;
  suggestedReorderQty: number | null;
  isFastMover: boolean;
  isSlowMover: boolean;
  isStale: boolean;
}

export function computeInsights(stock: number, movements: Movement[], now = new Date()): ItemInsights {
  const msDay = 24 * 60 * 60 * 1000;
  const since7 = now.getTime() - 7 * msDay;
  const since30 = now.getTime() - 30 * msDay;

  let soldLast7Days = 0;
  let soldLast30Days = 0;
  let lastMovementAt = 0;

  for (const m of movements) {
    const t = new Date(m.occurredAt).getTime();
    if (!Number.isNaN(t) && t > lastMovementAt) lastMovementAt = t;
    if (m.reason === 'sale') {
      const qty = Math.abs(m.delta);
      if (t >= since7) soldLast7Days += qty;
      if (t >= since30) soldLast30Days += qty;
    }
  }

  const avgDailySales30 = soldLast30Days / 30;
  const daysOfCover = avgDailySales30 > 0 ? stock / avgDailySales30 : null;
  const suggestedReorderQty = avgDailySales30 > 0 ? Math.max(0, Math.ceil(avgDailySales30 * 14 - Math.max(stock, 0))) : null;
  const isFastMover = soldLast7Days >= 10 || avgDailySales30 >= 2;
  const isSlowMover = soldLast30Days === 0 && stock > 0;
  const isStale = lastMovementAt > 0 ? (now.getTime() - lastMovementAt) > 14 * msDay : false;

  return { soldLast7Days, soldLast30Days, avgDailySales30, daysOfCover, suggestedReorderQty, isFastMover, isSlowMover, isStale };
}

export function formatDaysCover(days: number | null): string {
  if (days === null) return 'No sales data yet';
  if (days <= 0) return 'Out now';
  if (days < 1) return 'Less than 1 day';
  if (days < 7) return `${Math.ceil(days)} day${Math.ceil(days) === 1 ? '' : 's'} left`;
  return `${Math.round(days)} days left`;
}
