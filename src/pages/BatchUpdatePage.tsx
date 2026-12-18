import { useEffect, useMemo, useState } from 'react';
import { useInventory } from '../hooks/useInventory';
import { useToast } from '../components/ui/Toast';
import { Reveal } from '../components/ui/Reveal';
import { InventoryError, recordBatchMovements } from '../services/inventoryService';
import type { MovementReason } from '../types';

interface Props {
  onBack: () => void;
}

interface Row {
  id: string;
  itemId: string;
  reason: MovementReason;
  qty: string;
}

const REASONS: { value: MovementReason; label: string }[] = [
  { value: 'sale', label: 'Sold' },
  { value: 'restock', label: 'Restocked' },
  { value: 'spoilage', label: 'Spoiled/Damaged' },
  { value: 'return', label: 'Returned' },
];

function newRow(itemId = ''): Row {
  return { id: Math.random().toString(36).slice(2), itemId, reason: 'sale', qty: '1' };
}

export function BatchUpdatePage({ onBack }: Props) {
  const { items, loading } = useInventory();
  const { showToast } = useToast();
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [saving, setSaving] = useState(false);
  const [initialized, setInitialized] = useState(false);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  useEffect(() => {
    if (!initialized && items.length > 0 && rows.length === 1 && !rows[0].itemId) {
      setRows([newRow(items[0].id)]);
      setInitialized(true);
    }
  }, [initialized, items, rows]);

  function updateRow(id: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, newRow(items[0]?.id ?? '')]);
  }
  function removeRow(id: string) {
    setRows((prev) => (prev.length === 1 ? prev : prev.filter((r) => r.id !== id)));
  }

  const totalUnits = rows.reduce((sum, r) => {
    const n = Number(r.qty);
    return sum + (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  }, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (items.length === 0) {
      showToast('Add an item first before recording updates.', 'info');
      return;
    }

    const inputs = [];
    for (const row of rows) {
      if (!row.itemId) { showToast('Please choose an item for each row.', 'info'); return; }
      const qty = Number(row.qty);
      if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0) {
        showToast('Please enter a whole number for quantity.', 'info');
        return;
      }
      inputs.push({ itemId: row.itemId, reason: row.reason, qty });
    }

    setSaving(true);
    try {
      await recordBatchMovements(inputs);
      showToast(`Saved ${inputs.length} ${inputs.length === 1 ? 'update' : 'updates'}.`, 'success');
      onBack();
    } catch (err) {
      showToast(err instanceof InventoryError ? err.message : "Couldn't save that. Please try again.", 'info');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f6faf9]">
      <div className="mx-auto min-h-screen w-full max-w-4xl px-4 pb-10 pt-5 sm:px-6 lg:px-8">
        <Reveal y={8}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg text-sm font-medium text-[#0f766e] hover:text-[#115e59]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
              Back
            </button>
          </div>
        </Reveal>

        <Reveal y={12}>
          <div className="mb-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#0f766e]">Batch update</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#153d37]">Record multiple items at once</h1>
            <p className="mt-2 text-sm text-[#5f7470]">Perfect for end-of-day updates or after a few sales. Save everything in one go.</p>
          </div>
        </Reveal>

        <Reveal y={14} delay={40}>
          <form onSubmit={handleSubmit} className="rounded-2xl border border-[#dce8e5] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:p-6">
            {loading ? (
              <div className="space-y-3">{[1,2,3].map((n)=><div key={n} className="h-16 animate-pulse rounded-xl bg-[#f3f7f6]" />)}</div>
            ) : items.length === 0 ? (
              <div className="rounded-xl bg-[#f7faf9] px-4 py-6 text-center text-sm text-[#5f7470] ring-1 ring-[#edf2f1]">
                Add your items first, then you can record batch updates here.
              </div>
            ) : (
              <div className="space-y-3">
                {rows.map((row, index) => {
                  const selected = itemMap.get(row.itemId);
                  return (
                    <div key={row.id} className="grid gap-3 rounded-xl border border-[#edf2f1] bg-[#fbfdfc] p-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_120px_auto] sm:items-end">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-[#6a7f7b]">Item {index + 1}</label>
                        <select
                          value={row.itemId}
                          onChange={(e) => updateRow(row.id, { itemId: e.target.value })}
                          className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8"
                        >
                          <option value="">Choose an item...</option>
                          {items.map((item) => (
                            <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-[#6a7f7b]">What happened</label>
                        <select
                          value={row.reason}
                          onChange={(e) => updateRow(row.id, { reason: e.target.value as MovementReason })}
                          className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8"
                        >
                          {REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium uppercase tracking-[0.08em] text-[#6a7f7b]">Qty {selected ? `(${selected.unit})` : ''}</label>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          inputMode="numeric"
                          value={row.qty}
                          onChange={(e) => updateRow(row.id, { qty: e.target.value })}
                          className="min-h-[48px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 py-2.5 text-[15px] text-[#1a2e2b] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          className="inline-flex min-h-[48px] w-full items-center justify-center rounded-xl border border-[#e8dddd] bg-white px-3 text-sm font-medium text-[#8a5a5a] hover:bg-[#fff8f8] sm:w-auto"
                          aria-label="Remove row"
                          title="Remove"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}

                <button type="button" onClick={addRow} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-dashed border-[#bfd3ce] bg-[#f8fbfa] px-4 text-sm font-semibold text-[#35514d] hover:bg-[#f3fbf8]">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                  Add another item
                </button>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-4 border-t border-[#edf2f1] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[#5f7470]">
                Total units: <span className="font-semibold text-[#153d37]">{totalUnits}</span>
                <span className="ml-2 text-[#8a9a96]">· {rows.length} {rows.length === 1 ? 'row' : 'rows'}</span>
              </p>
              <div className="flex gap-3">
                <button type="button" onClick={onBack} className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-5 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]">Cancel</button>
                <button type="submit" disabled={saving || items.length === 0} className="inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#0f766e] px-5 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60">
                  {saving ? 'Saving...' : 'Save updates'}
                </button>
              </div>
            </div>
          </form>
        </Reveal>
      </div>
    </div>
  );
}
