export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function parseQuantityInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  if (!Number.isInteger(n)) return null; // MVP: whole units keep mental math simple
  return n;
}

export function parsePositiveInt(raw: string): number | null {
  const n = parseQuantityInput(raw);
  if (n === null) return null;
  if (n <= 0) return null;
  return n;
}

export function parseNonNegativeInt(raw: string): number | null {
  const n = parseQuantityInput(raw);
  if (n === null) return null;
  if (n < 0) return null;
  return n;
}

export function validateItemName(name: string): string | null {
  const n = normalizeName(name);
  if (!n) return 'Please add an item name.';
  if (n.length > 80) return 'Name is a bit too long.';
  return null;
}

export function validateUnit(unit: string): string | null {
  const u = normalizeName(unit);
  if (!u) return 'Please add a unit (like pcs or packs).';
  if (u.length > 24) return 'Unit name is a bit too long.';
  return null;
}
