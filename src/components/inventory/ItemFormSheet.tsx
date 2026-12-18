import { useEffect, useState } from 'react';
import { UNIT_PRESETS, type Item } from '../../types';
import { addItem, updateItem, InventoryError } from '../../services/inventoryService';
import { useToast } from '../ui/Toast';
import { normalizeName, parseNonNegativeInt, validateItemName, validateUnit } from '../../utils/validation';

interface Props {
  open: boolean;
  item?: Item | null; // if provided, edit mode
  onClose: () => void;
  onSaved: (itemId: string) => void;
}

export function ItemFormSheet({ open, item, onClose, onSaved }: Props) {
  const isEdit = !!item;
  const { showToast } = useToast();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [initialQty, setInitialQty] = useState('0');
  const [lowStockAt, setLowStockAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; unit?: string; qty?: string; threshold?: string; form?: string }>({});

  useEffect(() => {
    if (open) {
      setName(item?.name ?? '');
      setUnit(item?.unit ?? 'pcs');
      setInitialQty('0');
      setLowStockAt(item?.lowStockAt != null ? String(item.lowStockAt) : '');
      setErrors({});
      setSaving(false);
    }
  }, [open, item]);

  if (!open) return null;

  function validate() {
    const next: typeof errors = {};
    const nameErr = validateItemName(name);
    if (nameErr) next.name = nameErr;
    const unitErr = validateUnit(unit);
    if (unitErr) next.unit = unitErr;
    if (!isEdit) {
      const qty = parseNonNegativeInt(initialQty);
      if (qty === null) next.qty = 'Use a whole number (0 or more).';
    }
    if (lowStockAt.trim() !== '') {
      const t = parseNonNegativeInt(lowStockAt);
      if (t === null) next.threshold = 'Use a whole number (0 or more).';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!validate()) return;

    setSaving(true);
    try {
      const threshold = lowStockAt.trim() === '' ? null : parseNonNegativeInt(lowStockAt);
      if (isEdit && item) {
        await updateItem(item.id, {
          name: normalizeName(name),
          unit: normalizeName(unit),
          lowStockAt: threshold,
        });
        showToast('Item updated!', 'success');
        onSaved(item.id);
        onClose();
      } else {
        const qty = parseNonNegativeInt(initialQty) ?? 0;
        const created = await addItem({
          name: normalizeName(name),
          unit: normalizeName(unit),
          initialQty: qty,
          lowStockAt: threshold,
        });
        showToast('Item added!', 'success');
        onSaved(created.id);
        onClose();
      }
    } catch (err) {
      const msg = err instanceof InventoryError ? err.message : "Couldn't save that. Please try again.";
      setErrors((prev) => ({ ...prev, form: msg }));
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit item' : 'Add item'}>
      <button className="absolute inset-0 bg-[#142220]/35 animate-fade-in" aria-label="Close" onClick={onClose} tabIndex={-1} />
      <div className="relative z-10 w-full max-w-lg rounded-t-3xl border border-[#dce8e5] bg-white p-5 pb-[calc(20px+var(--safe-bottom))] shadow-2xl animate-slide-up sm:rounded-3xl sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#0f766e]">{isEdit ? 'Edit item' : 'New item'}</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-[#153d37]">{isEdit ? 'Update item details' : 'Add a new item'}</h2>
            <p className="mt-1 text-sm text-[#5f7470]">
              {isEdit ? 'Update the details you need.' : 'Just fill this in. No account needed.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#dce8e5] bg-white text-[#5f7470] hover:bg-[#f6faf9]"
            aria-label="Close"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="item-name" className="mb-1.5 block text-sm font-medium text-[#24413d]">Item name <span className="text-amber-700">*</span></label>
            <input
              id="item-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Milk tea"
              maxLength={80}
              autoFocus
              className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] placeholder:text-[#8a9a96] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/10"
            />
            {errors.name && <p className="mt-1.5 text-sm text-amber-800">{errors.name}</p>}
          </div>

          <div>
            <label htmlFor="item-unit" className="mb-1.5 block text-sm font-medium text-[#24413d]">Unit <span className="text-amber-700">*</span></label>
            <input
              id="item-unit"
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="pcs, packs, bottles..."
              maxLength={24}
              className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] placeholder:text-[#8a9a96] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/10"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {UNIT_PRESETS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setUnit(u)}
                  className={[
                    'rounded-full px-2.5 py-1 text-xs font-medium ring-1 transition-colors',
                    unit === u ? 'bg-[#ecfdf7] text-[#0f6a5f] ring-[#99d6c8]' : 'bg-white text-[#5f7470] ring-[#dce8e5] hover:bg-[#f6faf9]',
                  ].join(' ')}
                >
                  {u}
                </button>
              ))}
            </div>
            {errors.unit && <p className="mt-1.5 text-sm text-amber-800">{errors.unit}</p>}
          </div>

          {!isEdit && (
            <div>
              <label htmlFor="item-qty" className="mb-1.5 block text-sm font-medium text-[#24413d]">Starting stock</label>
              <input
                id="item-qty"
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={initialQty}
                onChange={(e) => setInitialQty(e.target.value)}
                placeholder="0"
                className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] placeholder:text-[#8a9a96] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/10"
              />
              <p className="mt-1.5 text-xs text-[#6a7f7b]">How many do you have now?</p>
              {errors.qty && <p className="mt-1.5 text-sm text-amber-800">{errors.qty}</p>}
            </div>
          )}

          <div>
            <label htmlFor="item-threshold" className="mb-1.5 block text-sm font-medium text-[#24413d]">
              Low-stock alert at <span className="font-normal text-[#6a7f7b]">(optional)</span>
            </label>
            <input
              id="item-threshold"
              type="number"
              min="0"
              step="1"
              inputMode="numeric"
              value={lowStockAt}
              onChange={(e) => setLowStockAt(e.target.value)}
              placeholder="e.g. 5"
              className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] placeholder:text-[#8a9a96] outline-none focus:border-[#0f766e] focus:ring-2 focus:ring-[#0f766e]/10"
            />
            <p className="mt-1.5 text-xs text-[#6a7f7b]">We’ll tell you when stock gets low.</p>
            {errors.threshold && <p className="mt-1.5 text-sm text-amber-800">{errors.threshold}</p>}
          </div>

          {errors.form && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              {errors.form}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 py-2.5 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center rounded-xl bg-[#0f766e] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#115e59] active:bg-[#134e4a] disabled:opacity-60"
            >
              {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Save item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
