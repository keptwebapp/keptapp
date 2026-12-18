import { useEffect, useMemo, useState } from 'react';
import type { ItemWithStock } from '../types';
import { getStockStatus, formatStock } from '../utils/stock';
import { useInventory, useActiveItemCount, useWeeklySummary, useRecentMovements } from '../hooks/useInventory';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { recordQuickRestock, recordQuickSale, undoMovement, InventoryError, addSampleItems } from '../services/inventoryService';
import { useToast } from '../components/ui/Toast';
import { Reveal } from '../components/ui/Reveal';
import { MOVEMENT_LABELS } from '../types';
import { formatDateTime } from '../utils/helpers';

interface Props {
  onAddItem: () => void;
  onOpenItem: (id: string) => void;
  onOpenSettings: () => void;
  onOpenBatch: () => void;
}

type Filter = 'all' | 'low' | 'out';
type Sort = 'updated' | 'name' | 'stock';
type View = 'items' | 'history';

function StatusPill({ online }: { online: boolean }) {
  return (
    <span className={['inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1', online ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'].join(' ')}>
      <span className={['h-1.5 w-1.5 rounded-full', online ? 'bg-emerald-500' : 'bg-amber-500'].join(' ')} />
      {online ? 'Online' : 'Offline'}
    </span>
  );
}

function stockBadge(item: ItemWithStock): { text: string; tone: string } | null {
  const status = getStockStatus(item.stock, item.lowStockAt);
  if (status === 'negative') return { text: 'Below zero', tone: 'text-red-700 bg-red-50 ring-red-200' };
  if (status === 'out_of_stock') return { text: 'Out of stock', tone: 'text-red-700 bg-red-50 ring-red-200' };
  if (status === 'low_stock') return { text: 'Low stock', tone: 'text-amber-800 bg-amber-50 ring-amber-200' };
  return null;
}

export function InventoryPage({ onAddItem, onOpenItem, onOpenSettings, onOpenBatch }: Props) {
  const { items, loading } = useInventory();
  const activeCount = useActiveItemCount();
  const weekly = useWeeklySummary();
  const recent = useRecentMovements(25);
  const online = useOnlineStatus();
  const { showToast } = useToast();
  const [view, setView] = useState<View>('items');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('updated');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const handler = (e: any) => { e.preventDefault(); setInstallPrompt(e); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', handler); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const stats = useMemo(() => {
    let low = 0; let out = 0; let healthy = 0;
    for (const i of items) {
      const s = getStockStatus(i.stock, i.lowStockAt);
      if (s === 'out_of_stock' || s === 'negative') out++;
      else if (s === 'low_stock') low++;
      else healthy++;
    }
    return { low, out, healthy };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = items.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q)) return false;
      const s = getStockStatus(item.stock, item.lowStockAt);
      if (filter === 'low') return s === 'low_stock';
      if (filter === 'out') return s === 'out_of_stock' || s === 'negative';
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'stock') return a.stock - b.stock;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return list;
  }, [items, query, filter, sort]);

  const attentionItems = items.filter((i) => getStockStatus(i.stock, i.lowStockAt) !== 'in_stock').slice(0, 5);

  function handleAddClick() { onAddItem(); }

  async function handleSale(item: ItemWithStock) {
    if (busyId) return; setBusyId(item.id);
    try {
      const m = await recordQuickSale(item.id, 1);
      showToast(`Sold 1 ${item.unit} of ${item.name}`, 'success', { duration: 3500, action: { label: 'Undo', onClick: async () => { try { await undoMovement(m.id); showToast('Sale undone.', 'info'); } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't undo that. Please try again.", 'info'); } } } });
    } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't save that sale. Please try again.", 'info'); } finally { setBusyId(null); }
  }

  async function handleRestock(item: ItemWithStock) {
    if (busyId) return; setBusyId(item.id);
    try {
      const m = await recordQuickRestock(item.id, 1);
      showToast(`Restocked 1 ${item.unit} of ${item.name}`, 'success', { duration: 3500, action: { label: 'Undo', onClick: async () => { try { await undoMovement(m.id); showToast('Restock undone.', 'info'); } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't undo that. Please try again.", 'info'); } } } });
    } catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't save that restock. Please try again.", 'info'); } finally { setBusyId(null); }
  }

  async function handleSeed() {
    if (seeding) return; setSeeding(true);
    try { await addSampleItems(); showToast('Sample items added. Try Sold or Restock!', 'success'); }
    catch (e) { showToast(e instanceof InventoryError ? e.message : "Couldn't add sample items right now.", 'info'); }
    finally { setSeeding(false); }
  }

  async function handleCopyRestockList() {
    const lines = items.filter((i) => getStockStatus(i.stock, i.lowStockAt) !== 'in_stock').map((i) => `- ${i.name}: ${formatStock(i.stock)} ${i.unit} left`);
    try { await navigator.clipboard.writeText(lines.length ? `Restock list:\n${lines.join('\n')}` : 'Everything is in stock right now.'); showToast('Restock list copied.', 'success'); }
    catch { showToast("Couldn't copy. Please try again.", 'info'); }
  }

  async function handleInstall() {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch { /* ignore */ }
    setInstallPrompt(null);
  }

  return (
    <div className="min-h-screen bg-[#f6faf9]">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 pb-20 pt-4 sm:px-6 lg:px-8">
        <Reveal y={8}>
          <header className="mb-6 flex items-center justify-between gap-4 border-b border-[#e3ecea] pb-4">
            <div className="flex items-center gap-3">
              <img src="/icons/applogo.png" alt="Kept logo" className="h-10 w-10 rounded-xl object-cover ring-1 ring-[#dce8e5]" />
              <div>
                <p className="text-[22px] font-semibold leading-none tracking-tight text-[#153d37]">Kept</p>
                <p className="mt-1 text-xs text-[#6a7f7b]">Simple stock tracking</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusPill online={online} />
              <button type="button" onClick={onOpenSettings} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#dce8e5] bg-white text-[#5f7470] hover:bg-[#f6faf9]" aria-label="Open settings">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 1-2.1-.27l-.13-.13a2 2 0 0 0-2.83 0l-.31.31a2 2 0 0 0 0 2.83l.13.13a2 2 0 0 1 .27 2.1l-.09.15a2 2 0 0 1-1.74 1H2a2 2 0 0 0-2 2v.44a2 2 0 0 0 2 2h.18a2 2 0 0 1 1.74 1l.09.15a2 2 0 0 1-.27 2.1l-.13.13a2 2 0 0 0 0 2.83l.31.31a2 2 0 0 0 2.83 0l.13-.13a2 2 0 0 1 2.1-.27l.15.09a2 2 0 0 1 1 1.74V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 1 2.1.27l.13.13a2 2 0 0 0 2.83 0l.31-.31a2 2 0 0 0 0-2.83l-.13-.13a2 2 0 0 1-.27-2.1l.09-.15a2 2 0 0 1 1.74-1H22a2 2 0 0 0 2-2v-.44a2 2 0 0 0-2-2h-.18a2 2 0 0 1-1.74-1l-.09-.15a2 2 0 0 1 .27-2.1l.13-.13a2 2 0 0 0 0-2.83l-.31-.31a2 2 0 0 0-2.83 0l-.13.13a2 2 0 0 1-2.1.27l-.15-.09a2 2 0 0 1-1-1.74V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></svg>
              </button>
            </div>
          </header>
        </Reveal>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="min-w-0 space-y-5">
            <Reveal y={10}>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight text-[#153d37]">Dashboard</h1>
                  <p className="mt-2 text-sm text-[#5f7470]">{activeCount} {activeCount === 1 ? 'item' : 'items'} <span className="mx-1.5 text-[#b7c9c5]">·</span> 7-day sold: <span className="font-medium text-[#35514d]">{weekly.sold}</span></p>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                  <button type="button" onClick={onOpenBatch} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]">Batch update</button>
                  <button type="button" onClick={handleAddClick} className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#0f766e] px-4 text-sm font-semibold text-white hover:bg-[#115e59]">+ Add item</button>
                </div>
              </div>
            </Reveal>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {([
                { key: 'all' as Filter, label: 'In stock', value: stats.healthy, tone: 'text-[#153d37]' },
                { key: 'low' as Filter, label: 'Low stock', value: stats.low, tone: stats.low > 0 ? 'text-amber-700' : 'text-[#153d37]' },
                { key: 'out' as Filter, label: 'Out of stock', value: stats.out, tone: stats.out > 0 ? 'text-red-700' : 'text-[#153d37]' },
              ]).map((s, i) => (
                <Reveal key={s.key} delay={i * 60} y={14}>
                  <button type="button" onClick={() => { setFilter(s.key); setView('items'); }} className={['w-full rounded-2xl border bg-white p-4 text-left transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_10px_24px_rgba(21,61,55,0.06)]', filter === s.key && view === 'items' ? 'border-[#0f766e] bg-[#f7fbfa]' : 'border-[#dce8e5] hover:border-[#bfd3ce]'].join(' ')}>
                    <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#6a7f7b]">{s.label}</p>
                    <p className={['mt-2 text-2xl font-semibold tabular-nums', s.tone].join(' ')}>{s.value}</p>
                  </button>
                </Reveal>
              ))}
            </div>

            <Reveal y={10} delay={30}>
              <div className="inline-flex w-full gap-1 rounded-2xl bg-[#eef4f2] p-1 sm:w-auto">
                {([
                  { key: 'items' as View, label: 'Items' },
                  { key: 'history' as View, label: 'History' },
                ]).map((tab) => {
                  const active = view === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setView(tab.key)}
                      className={[
                        'min-h-[42px] flex-1 rounded-xl px-6 text-sm font-semibold transition-all duration-300 ease-out sm:flex-none',
                        active
                          ? 'bg-white text-[#153d37] shadow-[0_1px_2px_rgba(15,23,42,0.06)]'
                          : 'text-[#6a7f7b] hover:text-[#35514d]',
                      ].join(' ')}
                    >
                      <span className="inline-flex items-center gap-2">
                        {tab.label}
                        {tab.key === 'history' && recent.length > 0 && (
                          <span className={['rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors', active ? 'bg-[#ecfdf7] text-[#0f6a5f]' : 'bg-white/70 text-[#7a8e8a]'].join(' ')}>
                            {recent.length}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Reveal>

            <div key={view} className="animate-fade-in space-y-5">
            {view === 'items' ? (
              <>
                <Reveal y={10} delay={40}>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="relative flex-1">
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#7a8e8a]"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg></span>
                      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items..." className="min-h-[46px] w-full rounded-xl border border-[#dce8e5] bg-white py-2.5 pl-10 pr-3 text-[15px] outline-none focus:border-[#0f766e] focus:ring-4 focus:ring-[#0f766e]/8" />
                    </div>
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="min-h-[46px] rounded-xl border border-[#dce8e5] bg-white px-3 text-sm font-medium text-[#35514d] outline-none focus:border-[#0f766e]">
                      <option value="updated">Recently updated</option>
                      <option value="name">Name</option>
                      <option value="stock">Lowest stock</option>
                    </select>
                  </div>
                </Reveal>

                {loading ? (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[1,2,3,4,5,6].map((n)=><div key={n} className="h-40 animate-pulse rounded-2xl border border-[#e6eeec] bg-white" />)}</div>
                ) : items.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#c9d9d5] bg-white px-6 py-14 text-center">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#0f766e]">Welcome to Kept</p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#153d37]">Track your stock in seconds</h2>
                    <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#5f7470]">Add your products, record sales or restocks, and know what needs attention.</p>
                    <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                      <button type="button" onClick={handleAddClick} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0f766e] px-5 py-3 text-sm font-semibold text-white hover:bg-[#115e59]">Add your first item</button>
                      <button type="button" onClick={handleSeed} disabled={seeding} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#d3e2de] bg-white px-5 py-3 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9] disabled:opacity-60">{seeding ? 'Adding samples...' : 'Try with sample items'}</button>
                    </div>
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="rounded-2xl border border-[#e6eeec] bg-white px-6 py-10 text-center"><p className="text-base font-medium text-[#153d37]">{filter === 'all' ? 'No matching items' : 'No items here'}</p><p className="mt-1 text-sm text-[#5f7470]">Try a different search or filter.</p></div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {filtered.map((item, index) => {
                      const badge = stockBadge(item);
                      const isBusy = busyId === item.id;
                      return (
                        <Reveal key={item.id} delay={Math.min(index * 20, 200)} y={12}>
                          <article className="group flex h-full flex-col rounded-2xl border border-[#dce8e5] bg-white p-4 transition-all duration-300 hover:-translate-y-1 hover:border-[#bfd3ce] hover:shadow-[0_14px_30px_rgba(21,61,55,0.08)]">
                            <button type="button" onClick={() => onOpenItem(item.id)} className="flex w-full items-start justify-between gap-3 text-left">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[16px] font-semibold text-[#153d37]">{item.name}</p>
                                <div className="mt-2 flex items-end gap-2">
                                  <span className={['text-2xl font-semibold tabular-nums tracking-tight', item.stock < 0 ? 'text-red-700' : item.stock === 0 ? 'text-red-700' : 'text-[#153d37]'].join(' ')}>{formatStock(item.stock)}</span>
                                  <span className="pb-0.5 text-sm text-[#5f7470]">{item.unit} left</span>
                                </div>
                                <div className="mt-2 min-h-[20px]">{badge && <span className={['inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', badge.tone].join(' ')}>{badge.text}</span>}</div>
                              </div>
                              <span className="mt-1 text-[#9aaaa6]" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m9 6 6 6-6 6"/></svg></span>
                            </button>
                            <div className="mt-auto grid grid-cols-2 gap-2 pt-4">
                              <button type="button" onClick={() => handleSale(item)} disabled={isBusy} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#f1d6d6] bg-[#fff8f8] px-3 text-sm font-semibold text-[#b42318] hover:bg-[#fef2f2] disabled:opacity-60">− Sold</button>
                              <button type="button" onClick={() => handleRestock(item)} disabled={isBusy} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#cfe7df] bg-[#f3fbf8] px-3 text-sm font-semibold text-[#0f6a5f] hover:bg-[#ecfdf7] disabled:opacity-60">+ Restock</button>
                            </div>
                          </article>
                        </Reveal>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <Reveal y={12}>
              <div className="rounded-2xl border border-[#dce8e5] bg-white transition-all duration-300 hover:shadow-[0_10px_24px_rgba(21,61,55,0.04)]">
                <div className="border-b border-[#edf2f1] px-5 py-4">
                  <h2 className="text-base font-semibold text-[#153d37]">Movement history</h2>
                  <p className="mt-1 text-sm text-[#5f7470]">Latest updates across all items.</p>
                </div>
                {recent.length === 0 ? (
                  <div className="px-5 py-10 text-center text-sm text-[#6a7f7b]">No history yet.</div>
                ) : (
                  <ul className="divide-y divide-[#edf2f1]">
                    {recent.map((m: any, index: number) => (
                      <li key={m.id} className="group flex items-center justify-between gap-4 px-5 py-3.5 transition-all duration-200 hover:bg-[#f8fbfa]" style={{ animation: `fade-in 260ms ease-out ${Math.min(index * 20, 200)}ms both` }}>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#24413d] group-hover:text-[#153d37]">{m.itemName}</p>
                          <p className="mt-0.5 text-xs text-[#6a7f7b]">{MOVEMENT_LABELS[m.reason as keyof typeof MOVEMENT_LABELS] || m.reason} · {formatDateTime(m.occurredAt)}</p>
                        </div>
                        <span className={['shrink-0 text-sm font-semibold tabular-nums transition-transform duration-200 group-hover:translate-x-0.5', m.delta > 0 ? 'text-emerald-700' : 'text-rose-700'].join(' ')}>{m.delta > 0 ? '+' : ''}{m.delta}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              </Reveal>
            )}
            </div>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-4">
            <Reveal y={12} delay={40}>
            <div className="rounded-2xl border border-[#dce8e5] bg-white p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(21,61,55,0.05)]">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#153d37]">Restock list</h2>
                <span className="text-xs font-medium text-[#6a7f7b]">{stats.low + stats.out}</span>
              </div>
              <p className="mt-1 text-sm text-[#5f7470]">{stats.low + stats.out === 0 ? 'Everything looks good.' : 'Items that need attention.'}</p>
              <div className="mt-4 space-y-2">
                {attentionItems.map((i) => (
                  <button key={i.id} type="button" onClick={() => onOpenItem(i.id)} className="group flex w-full items-center justify-between gap-3 rounded-xl px-2 py-2 text-left transition-all duration-200 hover:bg-[#f8fbfa] hover:translate-x-0.5">
                    <span className="min-w-0 truncate text-sm text-[#24413d] group-hover:text-[#153d37]">{i.name}</span>
                    <span className={['shrink-0 text-sm font-semibold tabular-nums', i.stock <= 0 ? 'text-red-700' : 'text-amber-700'].join(' ')}>{formatStock(i.stock)}</span>
                  </button>
                ))}
                {attentionItems.length === 0 && <p className="text-sm text-[#7a8e8a]">No items to restock.</p>}
              </div>
              {attentionItems.length > 0 && <button type="button" onClick={handleCopyRestockList} className="mt-4 text-sm font-medium text-[#0f766e] underline underline-offset-2">Copy restock list</button>}
            </div>
            </Reveal>

            {view !== 'history' && (
              <Reveal y={12} delay={80}>
              <div className="rounded-2xl border border-[#dce8e5] bg-white p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(21,61,55,0.05)]">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-[#153d37]">Recent history</h2>
                  <button type="button" onClick={() => setView('history')} className="text-xs font-medium text-[#0f766e] hover:underline">View all</button>
                </div>
                <div className="mt-4 space-y-3">
                  {recent.length === 0 ? (
                    <p className="text-sm text-[#6a7f7b]">No history yet.</p>
                  ) : recent.slice(0, 6).map((m: any) => (
                    <div key={m.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#24413d]">{m.itemName}</p>
                        <p className="mt-0.5 text-xs text-[#6a7f7b]">{MOVEMENT_LABELS[m.reason as keyof typeof MOVEMENT_LABELS] || m.reason}</p>
                      </div>
                      <div className="text-right">
                        <p className={['text-sm font-semibold tabular-nums', m.delta > 0 ? 'text-emerald-700' : 'text-rose-700'].join(' ')}>{m.delta > 0 ? '+' : ''}{m.delta}</p>
                        <p className="mt-0.5 text-[11px] text-[#8a9a96]">{new Date(m.occurredAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              </Reveal>
            )}

            {!installed && installPrompt && (
              <div className="rounded-2xl border border-[#d7ebe6] bg-[#f4fbf9] p-5">
                <p className="text-sm font-semibold text-[#153d37]">Install Kept</p>
                <p className="mt-1 text-sm text-[#5f7470]">Add to your home screen for easy access.</p>
                <button type="button" onClick={handleInstall} className="mt-3 inline-flex min-h-[40px] items-center rounded-xl bg-[#0f766e] px-4 text-sm font-semibold text-white hover:bg-[#115e59]">Install</button>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
