import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import {
  extractSmartXYColumns,
  guessXYColumns,
  parseSmartTabularData,
  type CharacterizationModuleHint,
  type SmartParsedTable,
} from '../utils/smartParser';
import type { Point2D } from '../math/regression';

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

  useEffect(() => {
    if (!request) return;
    setSkipRows(request.initialTable.autoSkipRows);
    const guessed = guessXYColumns(request.initialTable.headers, request.moduleHint);
    setXCol(guessed.xCol);
    setYCol(guessed.yCol);
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#141413]/45 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="column-mapper-title"
        className="w-full max-w-[680px] bg-white border border-[#D4D4CE] rounded-[4px] shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E4E0] bg-[#F7F7F5]">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-[#575753] shrink-0" />
            <div className="min-w-0">
              <h2
                id="column-mapper-title"
                className="text-xs font-semibold uppercase tracking-[0.07em] text-[#141413]"
              >
                Import Column Mapper
              </h2>
              <div className="text-[11px] font-mono text-[#575753] truncate mt-0.5">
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
            className="p-1 text-[#575753] hover:text-[#141413] rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mapping controls */}
        <div className="px-4 py-3 border-b border-[#E4E4E0] grid grid-cols-1 sm:grid-cols-[1fr_1fr_110px] gap-3">
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[#575753] mb-1">
              X Column {request.xLabelHint ? `(${request.xLabelHint})` : ''}
            </label>
            <select
              value={xCol}
              onChange={(e) => setXCol(Number(e.target.value))}
              disabled={!activeTable}
              className="w-full h-7 text-xs font-mono text-[#141413] bg-white border border-[#D4D4CE] rounded px-2 focus:outline-none focus:border-[#141413]"
            >
              {activeTable?.headers.map((h, i) => (
                <option key={i} value={i}>
                  Col {i + 1}: {h}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[#575753] mb-1">
              Y Column {request.yLabelHint ? `(${request.yLabelHint})` : ''}
            </label>
            <select
              value={yCol}
              onChange={(e) => setYCol(Number(e.target.value))}
              disabled={!activeTable}
              className="w-full h-7 text-xs font-mono text-[#141413] bg-white border border-[#D4D4CE] rounded px-2 focus:outline-none focus:border-[#141413]"
            >
              {activeTable?.headers.map((h, i) => (
                <option key={i} value={i}>
                  Col {i + 1}: {h}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-[0.07em] text-[#575753] mb-1">
              Skip Rows
            </label>
            <input
              type="number"
              min={0}
              max={Math.max(0, request.initialTable.rawLineCount - 3)}
              step={1}
              value={skipRows}
              onChange={(e) => setSkipRows(Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-7 text-xs font-mono text-[#141413] bg-white border border-[#D4D4CE] rounded px-2 text-right focus:outline-none focus:border-[#141413]"
            />
          </div>
        </div>

        {/* Preview Table */}
        <div className="px-4 py-3">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#575753]">
              First {previewRows.length} Parsed Rows
            </span>
            {xCol === yCol && (
              <span className="text-[11px] text-[#DC2626]">
                Select two distinct columns for X and Y.
              </span>
            )}
          </div>

          {!activeTable ? (
            <div className="p-3 text-xs text-[#DC2626] bg-[#FEF2F2] border border-[#FECACA] rounded">
              {activeParse && !activeParse.ok ? activeParse.error : 'Unable to parse table with current skip rows.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-[#E4E4E0] rounded">
              <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                <thead>
                  <tr className="bg-[#F7F7F5] border-b border-[#E4E4E0] text-left text-[#575753]">
                    <th className="py-1.5 px-2 font-medium w-9 text-[#8E8E88]">#</th>
                    {activeTable.headers.map((h, i) => {
                      const isX = i === xCol;
                      const isY = i === yCol;
                      return (
                        <th
                          key={i}
                          className={`py-1.5 px-2 font-medium whitespace-nowrap ${
                            isX
                              ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                              : isY
                              ? 'bg-[#FEF2F2] text-[#B91C1C]'
                              : 'text-[#575753]'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            {isX && (
                              <span className="text-[9px] font-semibold uppercase px-1 bg-[#DBEAFE] text-[#1D4ED8] rounded">
                                X
                              </span>
                            )}
                            {isY && (
                              <span className="text-[9px] font-semibold uppercase px-1 bg-[#FEE2E2] text-[#B91C1C] rounded">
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
                <tbody className="divide-y divide-[#E4E4E0]">
                  {previewRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-[#FAFAF8]">
                      <td className="py-1 px-2 text-[#8E8E88]">{rIdx + 1}</td>
                      {row.map((val, cIdx) => {
                        const isX = cIdx === xCol;
                        const isY = cIdx === yCol;
                        return (
                          <td
                            key={cIdx}
                            className={`py-1 px-2 whitespace-nowrap ${
                              isX
                                ? 'bg-[#EFF6FF]/45 text-[#141413] font-medium'
                                : isY
                                ? 'bg-[#FEF2F2]/45 text-[#141413] font-medium'
                                : 'text-[#575753]'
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
        <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-t border-[#E4E4E0] bg-[#F7F7F5]">
          <button
            type="button"
            onClick={onClose}
            className="h-7 px-3 text-xs font-medium text-[#575753] hover:text-[#141413] bg-white border border-[#D4D4CE] rounded transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="h-7 px-3.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-45 rounded transition-colors"
          >
            Import {activeTable ? `${activeTable.rows.length.toLocaleString()} pts` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};
