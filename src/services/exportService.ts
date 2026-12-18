import { db } from '../db/database';

const LAST_EXPORT_KEY = 'kept:lastExportAt';

export function getLastExportAt(): string | null {
  try {
    return localStorage.getItem(LAST_EXPORT_KEY);
  } catch {
    return null;
  }
}

function markExported() {
  try {
    localStorage.setItem(LAST_EXPORT_KEY, new Date().toISOString());
  } catch {
    // ignore
  }
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function timestampForFile(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export async function exportInventoryCsv(): Promise<void> {
  const items = await db.items.toArray();
  const movements = await db.movements.toArray();
  const totals = new Map<string, number>();
  for (const m of movements) {
    totals.set(m.itemId, (totals.get(m.itemId) ?? 0) + m.delta);
  }

  const header = [
    'id',
    'name',
    'unit',
    'current_stock',
    'low_stock_at',
    'status',
    'created_at',
    'updated_at',
  ];

  const rows = items
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => {
      const stock = totals.get(item.id) ?? 0;
      return [
        item.id,
        item.name,
        item.unit,
        stock,
        item.lowStockAt ?? '',
        item.archivedAt ? 'archived' : 'active',
        item.createdAt,
        item.updatedAt,
      ];
    });

  const csv = [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  downloadBlob(`kept-inventory-${timestampForFile()}.csv`, new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
  markExported();
}

export async function exportFullDataJson(): Promise<void> {
  const items = await db.items.toArray();
  const movements = await db.movements.toArray();

  // Also include computed stock per item for convenience.
  const totals = new Map<string, number>();
  for (const m of movements) {
    totals.set(m.itemId, (totals.get(m.itemId) ?? 0) + m.delta);
  }
  const itemsWithStock = items.map((i) => ({ ...i, currentStock: totals.get(i.id) ?? 0 }));

  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Kept',
    schemaVersion: 1,
    items: itemsWithStock,
    movements,
  };

  const json = JSON.stringify(payload, null, 2);
  downloadBlob(`kept-backup-${timestampForFile()}.json`, new Blob([json], { type: 'application/json' }));
  markExported();
}
