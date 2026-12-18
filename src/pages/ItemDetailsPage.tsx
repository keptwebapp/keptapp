import { useState } from 'react';
import { useItem } from '../hooks/useInventory';
import { useToast } from '../components/ui/Toast';
import { Reveal } from '../components/ui/Reveal';
import { formatStock, getStockStatus } from '../utils/stock';
import { formatDateTime } from '../utils/helpers';
import { computeInsights, formatDaysCover } from '../utils/insights';
import {
  archiveItem,
  unarchiveItem,
  recordQuickRestock,
  recordQuickSale,
  recordMovement,
  recordStockCount,
  undoMovement,
  InventoryError,
} from '../services/inventoryService';
import { parsePositiveInt } from '../utils/validation';
import type { MovementReason } from '../types';

interface Props {
  itemId: string;
  onBack: () => void;
  onEdit: () => void;
}

const REASON_OPTIONS: { value: MovementReason; label: string }[] = [
  { value: 'restock', label: 'Restock' },
  { value: 'sale', label: 'Sale' },
  { value: 'spoilage', label: 'Spoilage' },
  { value: 'return', label: 'Return' },
  { value: 'adjustment', label: 'Adjustment' },
];

export function ItemDetailsPage({ itemId, onBack, onEdit }: Props) {
  const data = useItem(itemId);
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [customReason, setCustomReason] = useState<MovementReason>('restock');
  const [customQty, setCustomQty] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [adjustDir, setAdjustDir] = useState<'add' | 'remove'>('add');
  const [showCount, setShowCount] = useState(false);
  const [countValue, setCountValue] = useState('');
  const [countError, setCountError] = useState<string | null>(null);

  if (data === undefined) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="h-10 w-32 animate-pulse rounded-lg bg-[#e8efed]" />
        <div className="mt-6 h-80 animate-pulse rounded-2xl bg-white" />
      </div>
    );
  }

  if (data === null) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <button type="button" onClick={onBack} className="mb-4 inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-[#0f766e]">Back to dashboard</button>
        <div className="rounded-2xl border border-[#e6eeec] bg-white p-8 text-center">
          <h2 className="text-lg font-semibold text-[#153d37]">Item not found</h2>
          <p className="mt-2 text-sm text-[#5f7470]">This item may have been removed from this device.</p>
        </div>
      </div>
    );
  }

  const { item, movements } = data;
  const status = getStockStatus(item.stock, item.lowStockAt);
  const insights = computeInsights(item.stock, movements);
  const statusMeta = {
    in_stock: { label: 'In stock', cls: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
    low_stock: { label: 'Low stock', cls: 'bg-amber-50 text-amber-800 ring-amber-200' },
    out_of_stock: { label: 'Out of stock', cls: 'bg-red-50 text-red-700 ring-red-200' },
    negative: { label: 'Below zero', cls: 'bg-red-50 text-red-700 ring-red-200' },
  }[status];

  async function handleQuick(delta: number, reason: 'sale' | 'restock', label: string) {
    if (busy) return;
    setBusy(true);
    try {
      const m = reason === 'sale' ? await recordQuickSale(item.id, Math.abs(delta)) : await recordQuickRestock(item.id, Math.abs(delta));
      showToast(label, 'success', {
        duration: 3500,
        action: { label: 'Undo', onClick: async () => { try { await undoMovement(m.id); showToast('Undone.', 'info'); } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't undo that. Please try again.", 'info'); } } },
      });
    } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't save that. Please try again.", 'info'); }
    finally { setBusy(false); }
  }

  async function handleStockCount(e: React.FormEvent) {
    e.preventDefault();
    setCountError(null);
    const finalCount = countValue.trim() === '0' ? 0 : parsePositiveInt(countValue);
    if (finalCount === null) { setCountError('Enter the actual stock count.'); return; }
    setBusy(true);
    try {
      const result = await recordStockCount(item.id, finalCount);
      if (!result) showToast('Stock already matches. No change needed.', 'info');
      else showToast(`Stock updated to ${finalCount} ${item.unit}.`, 'success');
      setShowCount(false);
      setCountValue('');
    } catch (err) {
      const msg = err instanceof InventoryError ? err.message : "Couldn't save that. Please try again.";
      setCountError(msg);
      showToast(msg, 'info');
    } finally { setBusy(false); }
  }

  async function handleCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCustomError(null);
    const qty = parsePositiveInt(customQty);
    if (qty === null) { setCustomError('Enter a quantity.'); return; }
    let delta = qty;
    if (customReason === 'sale' || customReason === 'spoilage') delta = -qty;
    if (customReason === 'restock' || customReason === 'return' || customReason === 'opening') delta = qty;
    if (customReason === 'adjustment') delta = adjustDir === 'add' ? qty : -qty;
    setBusy(true);
    try {
      await recordMovement({ itemId: item.id, delta, reason: customReason, note: customNote });
      showToast('Saved.', 'success');
      setCustomQty(''); setCustomNote(''); setShowCustom(false);
    } catch (err) {
      const msg = err instanceof InventoryError ? err.message : "Couldn't save that. Please try again.";
      setCustomError(msg); showToast(msg, 'info');
    } finally { setBusy(false); }
  }

  async function handleArchiveToggle() {
    if (busy) return;
    const nextArchived = !item.archivedAt;
    const ok = window.confirm(nextArchived ? `Hide "${item.name}" from your list?` : `Show "${item.name}" again?`);
    if (!ok) return;
    setBusy(true);
    try {
      if (nextArchived) { await archiveItem(item.id); showToast('Item hidden.', 'info'); }
      else { await unarchiveItem(item.id); showToast('Item back on your list.', 'success'); }
    } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't update that. Please try again.", 'info'); }
    finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen bg-[#f6faf9]">
      <div className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-10 pt-5 sm:px-6 lg:px-8">
        <Reveal y={8}>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-[#0f766e] hover:text-[#115e59]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
              Back to dashboard
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onEdit} className="inline-flex min-h-[40px] items-center rounded-xl border border-[#dce8e5] bg-white px-3 text-sm font-medium text-[#35514d] hover:bg-[#f6faf9]">Edit</button>
              <button type="button" onClick={handleArchiveToggle} className="inline-flex min-h-[40px] items-center rounded-xl border border-[#dce8e5] bg-white px-3 text-sm font-medium text-[#35514d] hover:bg-[#f6faf9]">{item.archivedAt ? 'Restore' : 'Archive'}</button>
            </div>
          </div>
        </Reveal>

        {item.archivedAt && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">This item is hidden for now. Restore it to use it again.</div>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
          <Reveal y={12}>
            <section className="rounded-2xl border border-[#dce8e5] bg-white p-5 sm:p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm text-[#6a7f7b]">{item.unit}</p>
                  <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#153d37] sm:text-3xl">{item.name}</h1>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className={['inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1', statusMeta.cls].join(' ')}>{statusMeta.label}</span>
                    {item.lowStockAt !== null && <span className="text-xs text-[#6a7f7b]">Low-stock alert at {item.lowStockAt}</span>}
                    <span className="text-xs text-[#8a9a96]">Updated {formatDateTime(item.updatedAt)}</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-[#f7faf9] px-5 py-4 ring-1 ring-[#edf2f1] sm:text-right">
                  <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#6a7f7b]">Available stock</p>
                  <p className={['mt-2 text-5xl font-semibold tabular-nums tracking-tight', item.stock < 0 ? 'text-red-700' : item.stock === 0 ? 'text-red-700' : 'text-[#153d37]'].join(' ')}>{formatStock(item.stock)}</p>
                  <p className="mt-1 text-sm text-[#5f7470]">{item.unit}</p>
                </div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-[#edf2f1] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Sold (7 days)</p>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-[#153d37]">{insights.soldLast7Days}</p>
                  <p className="mt-1 text-xs text-[#6a7f7b]">{insights.soldLast30Days} in 30 days</p>
                </div>
                <div className="rounded-xl border border-[#edf2f1] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Stock forecast</p>
                  <p className="mt-2 text-2xl font-semibold text-[#153d37]">{formatDaysCover(insights.daysOfCover)}</p>
                  <p className="mt-1 text-xs text-[#6a7f7b]">{insights.avgDailySales30 > 0 ? `${insights.avgDailySales30.toFixed(1)}/day avg` : 'No sales data yet'}</p>
                </div>
                <div className="rounded-xl border border-[#edf2f1] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Suggested restock</p>
                  <p className="mt-2 text-2xl font-semibold tabular-nums text-[#153d37]">{insights.suggestedReorderQty !== null ? `+${insights.suggestedReorderQty}` : '—'}</p>
                  <p className="mt-1 text-xs text-[#6a7f7b]">{insights.suggestedReorderQty !== null ? 'For about 2 weeks' : 'Add sales to get suggestions'}</p>
                </div>
              </div>
            </section>
          </Reveal>

          <Reveal y={12} delay={40}>
            <section className="rounded-2xl border border-[#dce8e5] bg-white p-5 sm:p-6">
              <h2 className="text-base font-semibold text-[#153d37]">Quick actions</h2>
              <p className="mt-1 text-sm text-[#5f7470]">Record changes fast. You can undo from the toast.</p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <button type="button" onClick={() => handleQuick(-1, 'sale', `Sold 1 ${item.unit}.`)} disabled={busy || !!item.archivedAt} className="inline-flex min-h-[52px] items-center justify-center rounded-xl border border-[#f1d6d6] bg-[#fff8f8] px-4 text-sm font-semibold text-[#b42318] hover:bg-[#fef2f2] disabled:opacity-50">− Sold 1</button>
                <button type="button" onClick={() => handleQuick(1, 'restock', `Restocked 1 ${item.unit}.`)} disabled={busy || !!item.archivedAt} className="inline-flex min-h-[52px] items-center justify-center rounded-xl border border-[#cfe7df] bg-[#f3fbf8] px-4 text-sm font-semibold text-[#0f6a5f] hover:bg-[#ecfdf7] disabled:opacity-50">+ Restock 1</button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button type="button" onClick={() => handleQuick(5, 'restock', `Restocked 5 ${item.unit}.`)} disabled={busy || !!item.archivedAt} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#dce8e5] bg-white text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9] disabled:opacity-50">+5</button>
                <button type="button" onClick={() => handleQuick(10, 'restock', `Restocked 10 ${item.unit}.`)} disabled={busy || !!item.archivedAt} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#dce8e5] bg-white text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9] disabled:opacity-50">+10</button>
                <button type="button" onClick={() => { setShowCustom((v) => !v); setCustomError(null); }} disabled={!!item.archivedAt} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#dce8e5] bg-white text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9] disabled:opacity-50">Custom</button>
              </div>

              {showCustom && !item.archivedAt && (
                <form onSubmit={handleCustomSubmit} className="mt-4 space-y-4 rounded-xl border border-[#edf2f1] bg-[#fbfdfc] p-4">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[#24413d]">Reason</label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {REASON_OPTIONS.map((opt) => (
                        <button key={opt.value} type="button" onClick={() => setCustomReason(opt.value)} className={['min-h-[42px] rounded-xl border px-3 text-sm font-medium', customReason === opt.value ? 'border-[#0f766e] bg-[#ecfdf7] text-[#0f6a5f]' : 'border-[#dce8e5] bg-white text-[#35514d] hover:bg-[#f6faf9]'].join(' ')}>{opt.label}</button>
                      ))}
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="qty" className="mb-1.5 block text-sm font-medium text-[#24413d]">Quantity</label>
                      <input id="qty" type="number" min="1" step="1" inputMode="numeric" value={customQty} onChange={(e) => setCustomQty(e.target.value)} placeholder="e.g. 10" className="min-h-[46px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 text-[15px] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8" />
                    </div>
                    {customReason === 'adjustment' ? (
                      <div>
                        <label className="mb-1.5 block text-sm font-medium text-[#24413d]">Direction</label>
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" onClick={() => setAdjustDir('add')} className={['min-h-[46px] rounded-xl border px-3 text-sm font-medium', adjustDir === 'add' ? 'border-[#0f766e] bg-[#ecfdf7] text-[#0f6a5f]' : 'border-[#dce8e5] bg-white text-[#35514d]'].join(' ')}>+ Add</button>
                          <button type="button" onClick={() => setAdjustDir('remove')} className={['min-h-[46px] rounded-xl border px-3 text-sm font-medium', adjustDir === 'remove' ? 'border-[#0f766e] bg-[#ecfdf7] text-[#0f6a5f]' : 'border-[#dce8e5] bg-white text-[#35514d]'].join(' ')}>− Remove</button>
                        </div>
                      </div>
                    ) : <div className="hidden sm:block" />}
                  </div>
                  <div>
                    <label htmlFor="note" className="mb-1.5 block text-sm font-medium text-[#24413d]">Note <span className="font-normal text-[#6a7f7b]">(optional)</span></label>
                    <input id="note" type="text" value={customNote} onChange={(e) => setCustomNote(e.target.value)} maxLength={200} placeholder="Optional note" className="min-h-[46px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 text-[15px] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8" />
                  </div>
                  {customError && <p className="text-sm text-amber-800">{customError}</p>}
                  <div className="flex gap-3">
                    <button type="button" onClick={() => setShowCustom(false)} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 text-sm font-semibold text-[#35514d]">Cancel</button>
                    <button type="submit" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0f766e] px-4 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60">{busy ? 'Saving...' : 'Save'}</button>
                  </div>
                </form>
              )}

              <div className="mt-6 border-t border-[#edf2f1] pt-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#153d37]">Stock count</h3>
                    <p className="mt-1 text-sm text-[#5f7470]">Match the real stock on hand.</p>
                  </div>
                  <button type="button" onClick={() => { setShowCount((v)=>!v); setCountError(null); }} disabled={!!item.archivedAt} className="text-sm font-semibold text-[#0f766e] hover:text-[#115e59] disabled:opacity-50">{showCount ? 'Close' : 'Open'}</button>
                </div>
                {showCount && !item.archivedAt && (
                  <form onSubmit={handleStockCount} className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label htmlFor="count-stock" className="mb-1.5 block text-sm font-medium text-[#24413d]">Actual stock</label>
                      <input id="count-stock" type="number" min="0" step="1" inputMode="numeric" value={countValue} onChange={(e)=>setCountValue(e.target.value)} placeholder={`e.g. ${Math.max(0, item.stock)}`} className="min-h-[46px] w-full rounded-xl border border-[#d3e2de] bg-white px-3 text-[15px] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8" />
                      {countError && <p className="mt-1.5 text-sm text-amber-800">{countError}</p>}
                    </div>
                    <button type="submit" disabled={busy} className="inline-flex min-h-[46px] items-center justify-center rounded-xl bg-[#0f766e] px-4 text-sm font-semibold text-white hover:bg-[#115e59] disabled:opacity-60">Save count</button>
                  </form>
                )}
              </div>
            </section>
          </Reveal>
        </div>
      </div>
    </div>
  );
}
