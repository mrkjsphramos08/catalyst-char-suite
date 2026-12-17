import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import {
  extractSmartXYColumns,
  guessXYColumns,
  parseSmartTabularData,
  type CharacterizationModuleHint,
  type SmartParsedTable,
} from '../utils/smartParser';
import type { Point2D } from '../math/regression';
import { useFocusTrap } from '../hooks/useFocusTrap';

export interface ColumnMapperRequest {
  fileName: string;
  rawText: string;
  initialTable: SmartParsedTable;
  moduleHint?: CharacterizationModuleHint;
  xLabelHint?: string;
  yLabelHint?: string;
  onConfirm: (result: {
    points: Point2D[];
    fileName: string;
    xHeader: string;
    yHeader: string;
    table: SmartParsedTable;
  }) => void;
}

interface ColumnMapperModalProps {
  request: ColumnMapperRequest | null;
  onClose: () => void;
}

export const ColumnMapperModal: React.FC<ColumnMapperModalProps> = ({ request, onClose }) => {
  const [skipRows, setSkipRows] = useState<number>(0);
  const [xCol, setXCol] = useState<number>(0);
  const [yCol, setYCol] = useState<number>(1);
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({ containerRef: modalRef, isOpen: Boolean(request), onClose });

  useEffect(() => {
    if (!request) return;
    setSkipRows(request.initialTable.autoSkipRows);
    const guessed = guessXYColumns(request.initialTable.headers, request.moduleHint);
    setXCol(guessed.xCol);
    setYCol(guessed.yCol);
  }, [request]);

  const activeParse = useMemo(() => {
    if (!request) return null;
    if (skipRows === request.initialTable.autoSkipRows) {
      return { ok: true as const, table: request.initialTable };
    }
    return parseSmartTabularData(request.rawText, { skipRows });
  }, [request, skipRows]);

  const activeTable = activeParse?.ok ? activeParse.table : null;

  useEffect(() => {
    if (!activeTable) return;
    if (xCol >= activeTable.columnCount) setXCol(0);
    if (yCol >= activeTable.columnCount) setYCol(Math.min(1, activeTable.columnCount - 1));
  }, [activeTable, xCol, yCol]);

  if (!request) return null;

  const previewRows = activeTable ? activeTable.rows.slice(0, 6) : [];
  const canConfirm = Boolean(activeTable && xCol !== yCol && activeTable.rows.length >= 3);

  const handleConfirm = () => {
    if (!activeTable || !canConfirm) return;
    const pts = extractSmartXYColumns(activeTable, xCol, yCol);
    request.onConfirm({
      points: pts,
      fileName: request.fileName,
      xHeader: activeTable.headers[xCol] ?? `Column ${xCol + 1}`,
      yHeader: activeTable.headers[yCol] ?? `Column ${yCol + 1}`,
      table: activeTable,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="column-mapper-title"
        className="w-full max-w-[680px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-xl overflow-hidden focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-hairline)] bg-[var(--bg-inspector)]">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-[var(--ink-secondary)] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="column-mapper-title"
                className="text-xs font-semibold uppercase tracking-[0.07em] text-[var(--ink-primary)]"
              >
                Import Column Mapper
              </h2>
              <div className="text-[11px] font-mono text-[var(--ink-secondary)] truncate mt-0.5">
                {request.fileName}
                {activeTable && (
                  <span>
                    {' · '}
                    {activeTable.delimiterLabel}
                    {' · '}
                    {activeTable.rows.length.toLocaleString()} rows × {activeTable.columnCount} cols
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close column mapper"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mapping controls */}
        <div className="px-4 py-3 border-b border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-[1fr_1fr_110px] gap-3">
          <div>
            <label
              htmlFor="column-mapper-x"
              className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)] mb-1"
            >
              X Column {request.xLabelHint ? `(${request.xLabelHint})` : ''}
            </label>
            <select
              id="column-mapper-x"
              value={xCol}
              onChange={(e) => setXCol(Number(e.target.value))}
              disabled={!activeTable}
              className="w-full h-7 text-xs font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] px-2 focus:border-[var(--cta-bg)]"
            >
              {activeTable?.headers.map((h, i) => (
                <option key={i} value={i}>
                  Col {i + 1}: {h}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="column-mapper-y"
              className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)] mb-1"
            >
              Y Column {request.yLabelHint ? `(${request.yLabelHint})` : ''}
            </label>
            <select
              id="column-mapper-y"
              value={yCol}
              onChange={(e) => setYCol(Number(e.target.value))}
              disabled={!activeTable}
              className="w-full h-7 text-xs font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] px-2 focus:border-[var(--cta-bg)]"
            >
              {activeTable?.headers.map((h, i) => (
                <option key={i} value={i}>
                  Col {i + 1}: {h}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="column-mapper-skip"
              className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)] mb-1"
            >
              Skip Rows
            </label>
            <input
              id="column-mapper-skip"
              type="number"
              min={0}
              max={Math.max(0, request.initialTable.rawLineCount - 3)}
              step={1}
              value={skipRows}
              onChange={(e) => setSkipRows(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-7 text-xs font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] px-2 text-right focus:border-[var(--cta-bg)]"
            />
          </div>
        </div>

        {/* Preview Table */}
        <div className="px-4 py-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)]">
              First {previewRows.length} Parsed Rows
            </span>
            {xCol === yCol && (
              <span role="alert" className="text-[11px] font-medium text-[var(--status-error)]">
                Select two distinct columns for X and Y.
              </span>
            )}
          </div>

          {!activeTable ? (
            <div
              role="alert"
              className="p-3 text-xs text-[var(--status-error)] bg-[var(--status-error-bg)] border border-[var(--status-error)]/30 rounded-[var(--radius-control)]"
            >
              {activeParse && !activeParse.ok
                ? activeParse.error
                : 'Unable to parse table with current skip rows.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-[var(--radius-control)]">
              <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-inspector)] border-b border-[var(--border-hairline)] text-left text-[var(--ink-secondary)]">
                    <th className="py-1.5 px-2 font-medium w-9 text-[var(--ink-muted)]">#</th>
                    {activeTable.headers.map((h, i) => {
                      const isX = i === xCol;
                      const isY = i === yCol;
                      return (
                        <th
                          key={i}
                          className={`py-1.5 px-2 font-medium whitespace-nowrap ${
                            isX
                              ? 'bg-[#EFF6FF] text-[var(--series-primary)]'
                              : isY
                              ? 'bg-[var(--status-error-bg)] text-[var(--status-error)]'
                              : 'text-[var(--ink-secondary)]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            {isX && (
                              <span className="text-[9px] font-semibold uppercase px-1 bg-[#DBEAFE] text-[var(--series-primary)] rounded-[var(--radius-control)]">
                                X
                              </span>
                            )}
                            {isY && (
                              <span className="text-[9px] font-semibold uppercase px-1 bg-[#FEE2E2] text-[var(--status-error)] rounded-[var(--radius-control)]">
                                Y
                              </span>
                            )}
                            <span className="truncate max-w-[140px]" title={h}>
                              {h}
                            </span>
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {previewRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[var(--bg-subtle)]">
                      <td className="py-1 px-2 text-[var(--ink-muted)]">{rIdx + 1}</td>
                      {row.map((val, cIdx) => {
                        const isX = cIdx === xCol;
                        const isY = cIdx === yCol;
                        return (
                          <td
                            key={cIdx}
                            className={`py-1 px-2 whitespace-nowrap ${
                              isX
                                ? 'bg-[#EFF6FF]/45 text-[var(--ink-primary)] font-medium'
                                : isY
                                ? 'bg-[var(--status-error-bg)]/55 text-[var(--ink-primary)] font-medium'
                                : 'text-[var(--ink-secondary)]'
                            }`}
                          >
                            {Number.isFinite(val) ? val : '—'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-inspector)]">
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-3 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="h-7 px-3.5 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors"
          >
            Import {activeTable ? `${activeTable.rows.length.toLocaleString()} pts` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};
