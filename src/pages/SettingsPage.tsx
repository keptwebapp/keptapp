import { useEffect, useState } from 'react';
import { useInventory, useActiveItemCount } from '../hooks/useInventory';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { exportFullDataJson, exportInventoryCsv, getLastExportAt } from '../services/exportService';
import { unarchiveItem, importItems, restoreBackup, InventoryError } from '../services/inventoryService';
import { useToast } from '../components/ui/Toast';
import { Reveal } from '../components/ui/Reveal';
import { formatStock } from '../utils/stock';
import { formatDateTime } from '../utils/helpers';

interface Props {
  onBack: () => void;
  onOpenItem: (id: string) => void;
}

export function SettingsPage({ onBack, onOpenItem }: Props) {
  const online = useOnlineStatus();
  const activeCount = useActiveItemCount();
  const { archivedItems } = useInventory();
  const { showToast } = useToast();
  const [exporting, setExporting] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [lastExportAt, setLastExportAt] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);

  useEffect(() => { setLastExportAt(getLastExportAt()); }, [exporting]);

  async function handleExport(kind: 'csv' | 'json') {
    setExporting(kind);
    try {
      if (kind === 'csv') await exportInventoryCsv();
      else await exportFullDataJson();
      setLastExportAt(getLastExportAt());
      showToast(kind === 'csv' ? 'CSV exported.' : 'JSON backup exported.', 'success');
    } catch (e) {
      console.error(e);
      showToast("Couldn't export right now. Please try again.", 'error');
    } finally {
      setExporting(null);
    }
  }

  function parseCsv(text: string): Array<Record<string, string>> {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const parseLine = (line: string) => {
      const out: string[] = []; let cur = ''; let q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) {
          if (ch === '"' && line[i+1] === '"') { cur += '"'; i++; }
          else if (ch === '"') { q = false; }
          else cur += ch;
        } else {
          if (ch === '"') q = true;
          else if (ch === ',') { out.push(cur); cur = ''; }
          else cur += ch;
        }
      }
      out.push(cur);
      return out.map((s) => s.trim());
    };
    const headers = parseLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
    return lines.slice(1).map((line) => {
      const cols = parseLine(line);
      const row: Record<string, string> = {};
      headers.forEach((h, i) => { row[h] = cols[i] ?? ''; });
      return row;
    });
  }

  async function handleImport(file: File) {
    setImporting(true);
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length === 0) { showToast('No items found in that file.', 'info'); return; }
      const inputs = rows.map((r) => ({
        name: r.name || r.item_name || r.product || '',
        unit: r.unit || r.units || 'pcs',
        stock: Number(r.current_stock ?? r.stock ?? r.quantity ?? r.starting_stock ?? 0),
        lowStockAt: r.low_stock_at === '' || r.low_stock_at === undefined ? null : Number(r.low_stock_at),
      })).filter((i) => i.name);
      const result = await importItems(inputs);
      showToast(`Imported ${result.created} item${result.created === 1 ? '' : 's'}${result.skipped ? `, skipped ${result.skipped}` : ''}.`, 'success');
    } catch (e) {
      console.error(e);
      showToast("Couldn't import that file. Please check the CSV format.", 'info');
    } finally {
      setImporting(false);
    }
  }

  async function handleRestoreBackup(file: File) {
    const ok = window.confirm('Restore this backup? This will replace the current items and history on this device.');
    if (!ok) return;
    setRestoringBackup(true);
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      await restoreBackup(payload);
      showToast('Backup restored.', 'success');
    } catch (e) {
      console.error(e);
      showToast(e instanceof InventoryError ? e.message : "Couldn't restore that backup file.", 'info');
    } finally {
      setRestoringBackup(false);
    }
  }

  function downloadCsvTemplate() {
    const csv = 'name,unit,current_stock,low_stock_at\nChocolate Chip Cookies,packs,20,5\nIced Coffee Bottle,bottles,24,6\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kept-import-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleRestore(id: string) {
    if (restoringId) return;
    setRestoringId(id);
    try {
      await unarchiveItem(id);
      showToast('Item restored to your inventory.', 'success');
    } catch (e) {
      showToast(e instanceof InventoryError ? e.message : "Couldn't restore that item. Please try again.", 'error');
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f6faf9]">
      <div className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-10 pt-5 sm:px-6 lg:px-8">
        <Reveal y={8}>
          <div className="mb-5 flex items-center justify-between gap-3">
            <button type="button" onClick={onBack} className="inline-flex min-h-[44px] items-center gap-2 rounded-lg text-sm font-medium text-[#0f766e] hover:text-[#115e59]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
              Back
            </button>
          </div>
        </Reveal>

        <Reveal y={12}>
          <div className="mb-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#0f766e]">Settings</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[#153d37]">Manage your Kept data</h1>
            <p className="mt-2 text-sm text-[#5f7470]">Backup, plan, and your data.</p>
          </div>
        </Reveal>

        <div className="grid gap-4 lg:grid-cols-2">
          <Reveal y={14} delay={30} className="lg:col-span-2">
            <section className="rounded-2xl border border-[#dce8e5] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <h2 className="text-base font-semibold text-[#153d37]">Your data</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-[#f7faf9] p-4 ring-1 ring-[#edf2f1]">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Local storage</p>
                  <p className="mt-2 text-sm font-medium text-[#24413d]">Saved on this device</p>
                  <p className="mt-1 text-xs text-[#5f7470]">Your items stay here, even without internet.</p>
                  <span className="mt-3 inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">Active</span>
                </div>
                <div className="rounded-xl bg-[#f7faf9] p-4 ring-1 ring-[#edf2f1]">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Connection</p>
                  <p className="mt-2 text-sm font-medium text-[#24413d]">{online ? 'Online' : 'Offline'}</p>
                  <p className="mt-1 text-xs text-[#5f7470]">{online ? 'Connected. Your data is still saved here first.' : 'No internet? No problem. Kept still works.'}</p>
                  <span className={['mt-3 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1', online ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'].join(' ')}>{online ? 'Online' : 'Offline'}</span>
                </div>
                <div className="rounded-xl bg-[#f7faf9] p-4 ring-1 ring-[#edf2f1]">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6a7f7b]">Backup</p>
                  <p className="mt-2 text-sm font-medium text-[#24413d]">{lastExportAt ? 'Backup saved' : 'No backup yet'}</p>
                  <p className="mt-1 text-xs text-[#5f7470]">{lastExportAt ? 'Your data has a backup copy.' : 'Export a copy to keep your items safe.'}</p>
                  <span className={['mt-3 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1', lastExportAt ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-800 ring-amber-200'].join(' ')}>{lastExportAt ? 'Backed up' : 'No backup yet'}</span>
                </div>
              </div>
              <div className="mt-4 rounded-xl bg-[#fffbeb] px-4 py-3 text-sm text-[#7a5b12] ring-1 ring-[#f3e3a2]">Tip: Export a JSON backup once in a while. If you change phone or clear browser data, you can restore it here.</div>
            </section>
          </Reveal>

          <Reveal y={14} delay={60}>
            <section className="h-full rounded-2xl border border-[#dce8e5] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#153d37]">Export your data</h2>
                  <p className="mt-1 text-sm text-[#5f7470]">Save a copy of your items.</p>
                </div>
                {lastExportAt ? (
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">Backed up</span>
                ) : (
                  <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">No backup yet</span>
                )}
              </div>
              <p className="mt-3 text-sm text-[#5f7470]">
                {lastExportAt ? <>Last export: <span className="font-medium text-[#35514d]">{formatDateTime(lastExportAt)}</span></> : 'No backup yet.'}
              </p>
              <div className="mt-4 flex flex-col gap-3">
                <button type="button" onClick={() => handleExport('csv')} disabled={exporting !== null} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#d3e2de] bg-white px-4 py-2.5 text-sm font-semibold text-[#35514d] transition-all hover:bg-[#f6faf9] active:scale-[0.99] disabled:opacity-60">
                  {exporting === 'csv' ? 'Exporting...' : 'Export inventory (CSV)'}
                </button>
                <button type="button" onClick={() => handleExport('json')} disabled={exporting !== null} className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#d3e2de] bg-white px-4 py-2.5 text-sm font-semibold text-[#35514d] transition-all hover:bg-[#f6faf9] active:scale-[0.99] disabled:opacity-60">
                  {exporting === 'json' ? 'Exporting...' : 'Export full backup (JSON)'}
                </button>
              </div>
              <p className="mt-3 text-xs text-[#6a7f7b]">CSV is for spreadsheet. JSON is full backup.</p>

              <div className="mt-5 border-t border-[#edf2f1] pt-4">
                <p className="text-sm font-medium text-[#24413d]">Import from CSV</p>
                <p className="mt-1 text-xs text-[#6a7f7b]">Bring in items from a spreadsheet. Use columns like: name, unit, current_stock, low_stock_at.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]">
                    <input type="file" accept=".csv,text/csv" className="hidden" disabled={importing} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleImport(f); e.currentTarget.value=''; }} />
                    {importing ? 'Importing...' : 'Choose CSV file'}
                  </label>
                  <button type="button" onClick={downloadCsvTemplate} className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]">Download CSV template</button>
                </div>
              </div>

              <div className="mt-5 border-t border-[#edf2f1] pt-4">
                <p className="text-sm font-medium text-[#24413d]">Restore a backup</p>
                <p className="mt-1 text-xs text-[#6a7f7b]">Use a JSON backup file to bring your data back on this device.</p>
                <label className="mt-3 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#d3e2de] bg-white px-4 text-sm font-semibold text-[#35514d] hover:bg-[#f6faf9]">
                  <input type="file" accept=".json,application/json" className="hidden" disabled={restoringBackup} onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleRestoreBackup(f); e.currentTarget.value=''; }} />
                  {restoringBackup ? 'Restoring...' : 'Restore JSON backup'}
                </label>
              </div>
            </section>
          </Reveal>

          <Reveal y={14} delay={90}>
            <section className="h-full rounded-2xl border border-[#dce8e5] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-[#153d37]">Free beta</h2>
                  <p className="mt-1 text-sm text-[#5f7470]">Kept is free to use right now. No limits while we’re in beta.</p>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#ecfdf7] px-2.5 py-1 text-xs font-semibold text-[#0f6a5f] ring-1 ring-[#cfe9e1]">Beta</span>
              </div>
              <div className="mt-4 rounded-xl bg-[#f7faf9] p-4 ring-1 ring-[#edf2f1]">
                <p className="text-sm font-medium text-[#24413d]">Active items</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-[#153d37]">{activeCount}</p>
                <p className="mt-1 text-sm text-[#5f7470]">Add as many items as you need.</p>
              </div>
            </section>
          </Reveal>

          <Reveal y={14} delay={120}>
            <section className="rounded-2xl border border-[#dce8e5] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <h2 className="text-base font-semibold text-[#153d37]">Archived items</h2>
              <p className="mt-1 text-sm text-[#5f7470]">Hidden for now, not deleted.</p>
              {archivedItems.length === 0 ? (
                <p className="mt-4 text-sm text-[#6a7f7b]">No archived items.</p>
              ) : (
                <ul className="mt-4 divide-y divide-[#edf2f1]">
                  {archivedItems.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <button type="button" onClick={() => onOpenItem(item.id)} className="min-w-0 flex-1 text-left">
                        <p className="truncate text-sm font-medium text-[#24413d]">{item.name}</p>
                        <p className="mt-0.5 text-xs text-[#6a7f7b]">{formatStock(item.stock)} {item.unit}</p>
                      </button>
                      <button type="button" onClick={() => handleRestore(item.id)} disabled={restoringId === item.id} className="inline-flex min-h-[36px] items-center rounded-lg border border-[#d3e2de] bg-white px-3 text-xs font-semibold text-[#35514d] hover:bg-[#f6faf9] disabled:opacity-60">
                        {restoringId === item.id ? 'Restoring...' : 'Restore'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </Reveal>
        </div>

        <Reveal y={10} delay={180}>
          <div className="px-1 pb-4 pt-8 text-center text-xs text-[#7a8e8a]">
            <p className="font-medium text-[#5f7470]">Kept</p>
            <p className="mt-1">Simple stock tracking, made easy.</p>
            <p className="mt-2">Made for small sellers.</p>
          </div>
        </Reveal>
      </div>
    </div>
  );
}
