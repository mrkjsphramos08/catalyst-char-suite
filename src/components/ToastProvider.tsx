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
      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, duration);
      timersRef.current.set(id, timer);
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
              className={`pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-[4px] shadow-md text-xs font-sans border ${
                toast.tone === 'error'
                  ? 'bg-[#18181B] text-white border-[#DC2626]/70'
                  : 'bg-[#18181B] text-white border-[#27272A]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium leading-snug text-white">{toast.message}</div>
                {toast.detail && (
                  <div className="text-[11px] font-mono text-[#A1A1AA] truncate mt-0.5">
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
                  className="shrink-0 h-6 px-2 text-[11px] font-medium text-[#141413] bg-white hover:bg-[#F3F3EF] rounded-[3px] transition-colors whitespace-nowrap"
                >
                  {toast.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 p-0.5 text-[#A1A1AA] hover:text-white transition-colors"
              >
                <X className="w-3.5 h-3.5" />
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
