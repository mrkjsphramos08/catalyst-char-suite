import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface SplitPaneProps {
  storageKey: string;
  defaultRatio?: number;
  minTopPx?: number;
  minBottomPx?: number;
  top: React.ReactNode;
  bottom: React.ReactNode;
}

const DEFAULT_RATIO = 0.58;

function readStoredRatio(key: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 0.82) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export const SplitPane: React.FC<SplitPaneProps> = ({
  storageKey,
  defaultRatio = DEFAULT_RATIO,
  minTopPx = 260,
  minBottomPx = 190,
  top,
  bottom,
}) => {
  const fullKey = `phaselab_split_${storageKey}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [ratio, setRatio] = useState<number>(() => readStoredRatio(fullKey, defaultRatio));
  const [dragging, setDragging] = useState(false);

  const persistRatio = useCallback(
    (next: number) => {
      try {
        window.localStorage.setItem(fullKey, next.toFixed(4));
      } catch {
        // ignore storage errors
      }
    },
    [fullKey]
  );

  const clampRatioToContainer = useCallback(
    (candidate: number): number => {
      const container = containerRef.current;
      if (!container) return Math.max(0.3, Math.min(0.8, candidate));
      const totalH = container.getBoundingClientRect().height;
      if (totalH <= 0) return Math.max(0.3, Math.min(0.8, candidate));
      const usableH = Math.max(1, totalH - 6);
      const minRatio = Math.min(0.75, minTopPx / usableH);
      const maxRatio = Math.max(minRatio, 1 - minBottomPx / usableH);
      return Math.max(minRatio, Math.min(maxRatio, candidate));
    },
    [minTopPx, minBottomPx]
  );

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
    const container = containerRef.current;
    if (!container) return;

    const handleMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const offsetY = ev.clientY - rect.top;
      const rawRatio = offsetY / rect.height;
      const clamped = clampRatioToContainer(rawRatio);
      setRatio(clamped);
    };

    const handleUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      setDragging(false);

      const rect = container.getBoundingClientRect();
      if (rect.height > 0) {
        const clamped = clampRatioToContainer((ev.clientY - rect.top) / rect.height);
        setRatio(clamped);
        persistRatio(clamped);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  useEffect(() => {
    if (!dragging) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
    };
  }, [dragging]);

  const handleReset = () => {
    const clamped = clampRatioToContainer(defaultRatio);
    setRatio(clamped);
    persistRatio(clamped);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const step = e.shiftKey ? 0.08 : 0.03;
      const next = clampRatioToContainer(ratio + (e.key === 'ArrowDown' ? step : -step));
      setRatio(next);
      persistRatio(next);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleReset();
    }
  };

  const topPct = Math.round(ratio * 100);

  return (
    <div
      ref={containerRef}
      data-testid={`split-pane-${storageKey}`}
      data-split-ratio={ratio.toFixed(4)}
      className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
    >
      {/* Top Pane (Hero Chart) */}
      <div
        data-testid={`split-top-${storageKey}`}
        style={{ flex: `${ratio} 1 0%`, minHeight: `${minTopPx}px` }}
        className="flex flex-col min-h-0 overflow-hidden"
      >
        {top}
      </div>

      {/* 6px Interactive Hairline Drag Handle */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label="Resize plot and analysis dock"
        aria-valuenow={topPct}
        aria-valuemin={25}
        aria-valuemax={80}
        data-testid={`split-handle-${storageKey}`}
        title={`Drag to resize plot & analysis dock · Double-click to reset (${Math.round(defaultRatio * 100)}/${Math.round((1 - defaultRatio) * 100)})`}
        onPointerDown={startDrag}
        onDoubleClick={handleReset}
        onKeyDown={handleKeyDown}
        className={`h-[6px] shrink-0 cursor-row-resize relative flex items-center justify-center group select-none border-y transition-colors ${
          dragging
            ? 'bg-[var(--bg-hover)] border-[var(--border-strong)]'
            : 'bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border-[var(--border-hairline)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`w-9 h-[2px] rounded-full transition-colors ${
            dragging
              ? 'bg-[var(--ink-primary)]'
              : 'bg-[var(--border-control)] group-hover:bg-[var(--ink-secondary)]'
          }`}
        />
      </div>

      {/* Bottom Pane (Tabbed Analysis Dock) */}
      <div
        data-testid={`split-bottom-${storageKey}`}
        style={{ flex: `${1 - ratio} 1 0%`, minHeight: `${minBottomPx}px` }}
        className="flex flex-col min-h-0 overflow-hidden"
      >
        {bottom}
      </div>
    </div>
  );
};
