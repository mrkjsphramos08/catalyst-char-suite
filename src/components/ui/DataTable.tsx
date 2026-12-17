import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  headerTitle?: string;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
  widthClass?: string;
  render: (row: T, index: number) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  onRowClick?: (row: T, index: number) => void;
  isRowActive?: (row: T, index: number) => boolean;
  emptyMessage?: string;
  className?: string;
  maxHeightClass?: string;
  testId?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  isRowActive,
  emptyMessage = 'No rows available.',
  className = '',
  maxHeightClass = '',
  testId,
}: DataTableProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [hasBottomOverflow, setHasBottomOverflow] = useState(false);

  const checkOverflow = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
    setHasBottomOverflow(remaining > 6);
  }, []);

  useEffect(() => {
    checkOverflow();
    const el = scrollRef.current;
    if (!el) return;
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(checkOverflow);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [checkOverflow, rows.length]);

  return (
    <div
      data-testid={testId}
      className={`relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)] ${className}`}
    >
      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label="Scrollable data table"
        onScroll={checkOverflow}
        className={`flex-1 min-h-0 overflow-auto ${maxHeightClass}`}
      >
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 z-10 bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
            <tr className="border-b border-[var(--border-hairline)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  title={col.headerTitle}
                  className={`py-2 px-3 font-semibold text-[10.5px] tracking-[0.03em] whitespace-nowrap bg-[var(--bg-subtle)] ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                  } ${col.widthClass ?? ''}`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="py-6 px-4 text-center text-xs text-[var(--ink-muted)]"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => {
                const active = isRowActive?.(row, idx) ?? false;
                return (
                  <tr
                    key={rowKey(row, idx)}
                    onClick={onRowClick ? () => onRowClick(row, idx) : undefined}
                    className={`transition-colors ${
                      onRowClick ? 'cursor-pointer' : ''
                    } ${
                      active
                        ? 'bg-[var(--bg-hover)] font-medium'
                        : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`py-1.5 px-3 whitespace-nowrap ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                        } ${col.mono ? 'font-mono tabular-nums' : ''} ${col.widthClass ?? ''}`}
                      >
                        {col.render(row, idx)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Subtle bottom scroll-shadow gradient cue when rows extend below fold */}
      {hasBottomOverflow && (
        <div
          aria-hidden="true"
          data-testid="table-scroll-shadow"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/75 to-transparent border-b border-[var(--border-hairline)]/40"
        />
      )}
    </div>
  );
}
