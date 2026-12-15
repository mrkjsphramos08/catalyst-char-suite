import React, { useRef, useState } from 'react';
import { Upload, X, FileText } from 'lucide-react';
import { parseTabularData, extractXYColumns, type ParsedTable } from '../math/parser';
import { isJcampText, parseJcampDx, type JcampSpectrum } from '../math/jcamp';
import { isRruffText, parseRruffTxt, type RruffParsedSpectrum } from '../math/rruff';
import type { Point2D } from '../math/regression';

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
  allowJcamp?: boolean;
  allowRruff?: boolean;
  onDataLoaded: (dataset: UploadedDataset) => void;
  onClear?: () => void;
  activeDataset?: UploadedDataset | null;
  compact?: boolean;
}

export const DataUploader: React.FC<DataUploaderProps> = ({
  label = 'Upload Experimental Data',
  hint = '.csv, .tsv, .xy, .txt (headers auto-skipped)',
  accept = '.csv,.tsv,.xy,.txt,text/plain,text/csv',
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

  const processFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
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
        } catch (err) {
          setError(
            `${file.name}: ${
              err instanceof Error ? err.message : 'Failed to parse JCAMP-DX file.'
            }`
          );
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
        } catch (err) {
          setError(
            `${file.name}: ${
              err instanceof Error ? err.message : 'Failed to parse RRUFF .txt file.'
            }`
          );
        }
        return;
      }

      const parsed = parseTabularData(text);
      if (!parsed.ok) {
        setError(`${file.name}: ${parsed.error}`);
        return;
      }
      setError(null);
      const xCol = 0;
      const yCol = 1;
      const points = extractXYColumns(parsed.table, xCol, yCol);
      onDataLoaded({
        fileName: file.name,
        table: parsed.table,
        xCol,
        yCol,
        points,
      });
    };
    reader.onerror = () => {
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
        className={`border border-dashed rounded-md transition-colors ${
          isDragging
            ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
            : 'border-[#C7CBD4] bg-[#F7F7F5]/70 hover:border-[#94A3B8]'
        } ${compact ? 'px-2.5 py-2' : 'px-3 py-2.5'}`}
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
            <p className="text-xs font-medium text-[#111318] truncate">{label}</p>
            <p className="text-[11px] text-[#5A6070] truncate">{hint}</p>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#111318] bg-white border border-[#E2E4E9] rounded hover:bg-[#F7F7F5] hover:border-[#94A3B8] transition-colors shrink-0 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
            <span>Browse</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-2.5 py-2 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded"
        >
          <span className="font-semibold">Parse Error: </span>
          {error}
        </div>
      )}

      {activeDataset && (
        <div className="p-2.5 bg-[#F7F7F5] border border-[#E2E4E9] rounded space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <FileText className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" aria-hidden="true" />
              <span className="text-xs font-medium text-[#111318] truncate">
                {activeDataset.fileName}
              </span>
            </div>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                aria-label={`Remove uploaded file ${activeDataset.fileName}`}
                className="p-0.5 text-[#5A6070] hover:text-[#111318] rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <p className="text-[11px] font-mono text-[#5A6070]">
            {activeDataset.table.rows.length} pts · {activeDataset.table.columnCount} cols ·{' '}
            {activeDataset.table.delimiterLabel}
          </p>

          {activeDataset.table.columnCount > 2 && (
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#E2E4E9]">
              <label className="block">
                <span className="block text-[11px] text-[#5A6070] mb-0.5">X Column</span>
                <select
                  value={activeDataset.xCol}
                  onChange={(e) => handleColSwitch(Number(e.target.value), activeDataset.yCol)}
                  className="w-full px-2 py-1 text-xs font-mono bg-white border border-[#E2E4E9] rounded text-[#111318]"
                >
                  {activeDataset.table.headers.map((h, idx) => (
                    <option key={`x-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[11px] text-[#5A6070] mb-0.5">Y Column</span>
                <select
                  value={activeDataset.yCol}
                  onChange={(e) => handleColSwitch(activeDataset.xCol, Number(e.target.value))}
                  className="w-full px-2 py-1 text-xs font-mono bg-white border border-[#E2E4E9] rounded text-[#111318]"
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
