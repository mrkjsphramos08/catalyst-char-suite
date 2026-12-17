import React, { useRef, useState } from 'react';
import { Upload, X, FileText } from 'lucide-react';
import { extractXYColumns, type ParsedTable } from '../math/parser';
import { isJcampText, parseJcampDx, type JcampSpectrum } from '../math/jcamp';
import { isRruffText, parseRruffTxt, type RruffParsedSpectrum } from '../math/rruff';
import type { Point2D } from '../math/regression';
import { useFileImport } from '../context/FileImportContext';
import { useToast } from './ToastProvider';
import type { CharacterizationModuleHint } from '../utils/smartParser';

export interface UploadedDataset {
  fileName: string;
  table: ParsedTable;
  xCol: number;
  yCol: number;
  points: Point2D[];
  jcamp?: JcampSpectrum;
  rruff?: RruffParsedSpectrum;
}

interface DataUploaderProps {
  label?: string;
  hint?: string;
  accept?: string;
  moduleHint?: CharacterizationModuleHint;
  allowJcamp?: boolean;
  allowRruff?: boolean;
  onDataLoaded: (dataset: UploadedDataset) => void;
  onClear?: () => void;
  activeDataset?: UploadedDataset | null;
  compact?: boolean;
}

const MODULE_FORMAT_HINTS: Record<CharacterizationModuleHint, string> = {
  xrd: '.xy, .csv, .tsv, .ras, .txt (2θ vs Intensity)',
  raman: '.txt (RRUFF), .csv, .tsv, .xy (Shift cm⁻¹ vs Intensity)',
  ftir: '.jdx, .dx (JCAMP-DX), .csv, .tsv, .xy (cm⁻¹ vs %T/Abs)',
  tauc: '.csv, .tsv, .xy, .txt (λ nm or hν eV vs Abs/%R/%T)',
  bet: '.csv, .tsv, .xy, .txt (P/P₀ vs Vol STP cm³/g)',
};

export const DataUploader: React.FC<DataUploaderProps> = ({
  label = 'Upload Experimental Data',
  hint,
  accept = '.csv,.tsv,.xy,.ras,.txt,text/plain,text/csv',
  moduleHint,
  allowJcamp = false,
  allowRruff = false,
  onDataLoaded,
  onClear,
  activeDataset,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const { importTabularText } = useFileImport();
  const { showToast } = useToast();

  const resolvedHint =
    hint ??
    (moduleHint
      ? MODULE_FORMAT_HINTS[moduleHint]
      : '.csv, .tsv, .xy, .ras, .txt (headers auto-skipped)');

  const processFile = (file: File) => {
    setIsParsing(true);
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      // Yield one tick on larger files so loading indicator paints cleanly before parsing
      const runParse = () => {
        try {
          if (allowJcamp && isJcampText(text, file.name)) {
            try {
              const spec = parseJcampDx(text);
              setError(null);
              const yLabel =
                spec.yMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)';
              onDataLoaded({
                fileName: file.name,
                table: {
                  headers: ['Wavenumber (cm⁻¹)', yLabel],
                  rows: spec.points.map((p) => [p.x, p.y]),
                  columnCount: 2,
                  delimiterLabel: `JCAMP-DX (${spec.yMode === 'transmittance' ? '%T' : 'Abs'})`,
                  skippedHeaderLines: 0,
                },
                xCol: 0,
                yCol: 1,
                points: spec.points,
                jcamp: spec,
              });
              showToast({
                message: `Loaded ${file.name}`,
                detail: `JCAMP-DX · ${spec.points.length.toLocaleString()} pts`,
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to parse JCAMP-DX file.';
              setError(`${file.name}: ${msg}`);
              showToast({ message: `Could not parse ${file.name}`, detail: msg, tone: 'error' });
            }
            return;
          }

          if (allowRruff && isRruffText(text, file.name)) {
            try {
              const rruff = parseRruffTxt(text, file.name);
              setError(null);
              onDataLoaded({
                fileName: file.name,
                table: {
                  headers: ['Raman Shift (cm⁻¹)', 'Intensity'],
                  rows: rruff.points.map((p) => [p.x, p.y]),
                  columnCount: 2,
                  delimiterLabel: rruff.rruffId ? `RRUFF (${rruff.rruffId})` : 'RRUFF ASCII',
                  skippedHeaderLines: 0,
                },
                xCol: 0,
                yCol: 1,
                points: rruff.points,
                rruff,
              });
              showToast({
                message: `Loaded ${file.name}`,
                detail: `RRUFF · ${rruff.points.length.toLocaleString()} pts`,
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Failed to parse RRUFF .txt file.';
              setError(`${file.name}: ${msg}`);
              showToast({ message: `Could not parse ${file.name}`, detail: msg, tone: 'error' });
            }
            return;
          }

          importTabularText(text, file.name, {
            moduleHint,
            onDataLoaded: (points, confirmedName, meta) => {
              setError(null);
              if (!meta) return;
              const xIdx = Math.max(0, meta.table.headers.indexOf(meta.xHeader));
              const yIdx = Math.max(
                0,
                meta.table.headers.findIndex((h, idx) => h === meta.yHeader && idx !== xIdx),
              );
              onDataLoaded({
                fileName: confirmedName,
                table: meta.table,
                xCol: xIdx,
                yCol: yIdx >= 0 ? yIdx : Math.min(1, meta.table.columnCount - 1),
                points,
              });
            },
            onError: (msg) => setError(`${file.name}: ${msg}`),
          });
        } finally {
          setIsParsing(false);
        }
      };

      if (file.size > 150_000) {
        window.setTimeout(runParse, 16);
      } else {
        runParse();
      }
    };
    reader.onerror = () => {
      setIsParsing(false);
      setError(`Could not read file "${file.name}". Please try another tabular text file.`);
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleColSwitch = (nextX: number, nextY: number) => {
    if (!activeDataset) return;
    const points = extractXYColumns(activeDataset.table, nextX, nextY);
    onDataLoaded({
      ...activeDataset,
      xCol: nextX,
      yCol: nextY,
      points,
    });
  };

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`border rounded-[var(--radius-control)] transition-colors ${
          isDragging
            ? 'border-[var(--cta-bg)] bg-[var(--bg-hover)]'
            : 'border-[var(--border-control)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
        } ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2'}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          onChange={handleFileChange}
          aria-label={label}
          className="sr-only"
          id={`uploader-${label.replace(/\s+/g, '-').toLowerCase()}`}
        />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--ink-primary)] truncate">
              {isParsing ? 'Parsing dataset…' : label}
            </p>
            <p className="text-[11px] font-mono text-[var(--ink-muted)] truncate">{resolvedHint}</p>
          </div>
          <button
            type="button"
            disabled={isParsing}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1 min-h-[28px] h-7 px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-inspector)] border border-[var(--border-control)] rounded-[var(--radius-control)] hover:bg-[var(--bg-hover)] transition-colors shrink-0 whitespace-nowrap disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
            <span>{isParsing ? 'Loading…' : 'Browse'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-2.5 py-1.5 text-xs text-[var(--status-error)] bg-[var(--status-error-bg)] border border-[var(--status-error)]/30 rounded-[var(--radius-control)]"
        >
          <span className="font-semibold">Parse Error: </span>
          {error}
        </div>
      )}

      {activeDataset && (
        <div className="p-2 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <FileText
                className="w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0"
                aria-hidden="true"
              />
              <span className="text-xs font-medium text-[var(--ink-primary)] truncate">
                {activeDataset.fileName}
              </span>
            </div>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                aria-label={`Remove uploaded file ${activeDataset.fileName}`}
                className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-[11px] font-mono text-[var(--ink-muted)]">
            {activeDataset.table.rows.length.toLocaleString()} pts · {activeDataset.table.columnCount} cols ·{' '}
            {activeDataset.table.delimiterLabel}
          </p>

          {activeDataset.table.columnCount > 2 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              <label className="block">
                <span className="block text-[10px] text-[var(--ink-secondary)] mb-0.5">
                  X Column
                </span>
                <select
                  value={activeDataset.xCol}
                  onChange={(e) => handleColSwitch(Number(e.target.value), activeDataset.yCol)}
                  className="w-full h-7 px-1.5 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                >
                  {activeDataset.table.headers.map((h, idx) => (
                    <option key={`x-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] text-[var(--ink-secondary)] mb-0.5">
                  Y Column
                </span>
                <select
                  value={activeDataset.yCol}
                  onChange={(e) => handleColSwitch(activeDataset.xCol, Number(e.target.value))}
                  className="w-full h-7 px-1.5 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                >
                  {activeDataset.table.headers.map((h, idx) => (
                    <option key={`y-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
