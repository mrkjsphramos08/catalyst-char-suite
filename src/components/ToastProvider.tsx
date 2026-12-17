import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface ToastOptions {
  message: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'default' | 'error';
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismissToast = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (options: ToastOptions) => {
      const id = nextIdRef.current++;
      const duration = options.durationMs ?? 3500;
      setToasts((prev) => [...prev.slice(-2), { ...options, id }]);
      if (duration > 0) {
        const timer = window.setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
    },
    [dismissToast]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-[380px] pointer-events-none print:hidden"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-sm)] shadow-[var(--shadow-popover)] text-xs font-sans border ${
                toast.tone === 'error'
                  ? 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-[var(--status-error)]'
                  : 'bg-[var(--ink-primary)] text-[var(--bg-canvas)] border-[var(--ink-secondary)]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium leading-snug text-[var(--bg-canvas)]">{toast.message}</div>
                {toast.detail && (
                  <div className="text-[11px] font-mono text-[var(--border-strong)] truncate mt-0.5">
                    {toast.detail}
                  </div>
                )}
              </div>
              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => {
                    toast.onAction?.();
                    dismissToast(toast.id);
                  }}
                  className="shrink-0 min-h-[24px] px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] rounded-[3px] transition-colors whitespace-nowrap"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--border-strong)] hover:text-[var(--bg-canvas)] rounded-[3px] transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
