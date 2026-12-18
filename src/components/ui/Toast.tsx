import { createContext, useCallback, useContext, useMemo, useState } from 'react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
  duration: number;
}

interface ToastContextValue {
  showToast: (message: string, tone?: ToastTone, opts?: { action?: ToastAction; duration?: number }) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const remove = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = 'success', opts?: { action?: ToastAction; duration?: number }) => {
    const id = Date.now() + Math.random();
    const duration = opts?.duration ?? (opts?.action ? 4200 : 2400);
    setToasts((prev) => [...prev.filter((t) => t.tone !== 'success' || !t.action), { id, message, tone, action: opts?.action, duration }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, duration);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 px-4 pb-[calc(16px+var(--safe-bottom))]">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={[
              'pointer-events-auto animate-slide-up rounded-2xl px-4 py-3 text-sm font-medium shadow-lg ring-1 flex items-center gap-3 max-w-[min(92vw,420px)]',
              t.tone === 'success' && 'bg-[#153d37] text-white ring-white/10',
              t.tone === 'error' && 'bg-[#7c3a2d] text-white ring-white/10',
              t.tone === 'info' && 'bg-white text-[#1a2e2b] ring-[#dce8e5]',
            ]
              .filter(Boolean)
              .join(' ')}
            role="status"
            aria-live="polite"
          >
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await t.action?.onClick();
                  } finally {
                    remove(t.id);
                  }
                }}
                className={[
                  'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold underline underline-offset-2',
                  t.tone === 'info' ? 'text-[#0f766e] hover:bg-[#f6faf9]' : 'text-white/95 hover:bg-white/10',
                ].join(' ')}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
