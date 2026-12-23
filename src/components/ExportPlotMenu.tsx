import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardCopy,
  Download,
  FileCode2,
  FileSpreadsheet,
  Image as ImageIcon,
} from 'lucide-react';
import { useToast } from './ToastProvider';
import {
  renderSvgToPngBlob,
  sanitizeFilename,
  type PlotExportOptions,
} from '../utils/plotExport';
import {
  getJournalExportDimensions,
  JOURNAL_PRESETS,
  type JournalPresetId,
} from '../utils/figureStyle';

export interface PlotCsvExportConfig {
  filename: string;
  metadata?: Array<[string, string]>;
  headers: string[];
  rows: (string | number)[][];
}

export interface ExportSvgPayload {
  svg: string;
  width: number;
  height: number;
  svgWidthAttr?: string;
  svgHeightAttr?: string;
}

interface ExportPlotMenuProps {
  baseFilename: string;
  getSvgString: (
    options?: PlotExportOptions
  ) => ExportSvgPayload | null | Promise<ExportSvgPayload | null>;
  csvExport?: PlotCsvExportConfig;
  journalPreset?: JournalPresetId;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildCsvString(csvExport: PlotCsvExportConfig): string {
  const lines: string[] = [];
  if (csvExport.metadata && csvExport.metadata.length > 0) {
    lines.push('# PhaseLab Offline Scientific Workbench Export');
    for (const [key, val] of csvExport.metadata) {
      lines.push(`# ${key}: ${val}`);
    }
  }
  lines.push(csvExport.headers.join(','));
  for (const r of csvExport.rows) {
    lines.push(
      r
        .map((cell) => {
          if (typeof cell === 'number') {
            return Number.isFinite(cell) ? cell.toString() : '';
          }
          const s = String(cell);
          return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}

export const ExportPlotMenu: React.FC<ExportPlotMenuProps> = ({
  baseFilename,
  getSvgString,
  csvExport,
  journalPreset = 'workbench',
}) => {
  const [open, setOpen] = useState(false);
  const [exportingDpi, setExportingDpi] = useState<300 | 600 | null>(null);
  const isJournalMode = journalPreset !== 'workbench';
  const presetSpec = JOURNAL_PRESETS[journalPreset] ?? JOURNAL_PRESETS.workbench;
  const [background, setBackground] = useState<'white' | 'transparent'>('white');
  const [includeTitle, setIncludeTitle] = useState(!isJournalMode);
  const containerRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

  // Sync sensible publication defaults when switching between Workbench and Journal presets
  useEffect(() => {
    setIncludeTitle(journalPreset === 'workbench');
    if (JOURNAL_PRESETS[journalPreset]?.preferTransparent) {
      setBackground('transparent');
    } else {
      setBackground('white');
    }
  }, [journalPreset]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const exportOptions: PlotExportOptions = { background, includeTitle };

  const previewPhys300 = getJournalExportDimensions(journalPreset, 300, 820, 420);
  const previewPhys600 = getJournalExportDimensions(journalPreset, 600, 820, 420);

  const handleExportSvg = async () => {
    const data = await getSvgString(exportOptions);
    if (!data) return;
    const cleanBase = sanitizeFilename(baseFilename.replace(/\.svg$/i, ''));
    const suffix = isJournalMode ? `_${journalPreset}` : '';
    const filename = `${cleanBase}${suffix}.svg`;
    const blob = new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    setOpen(false);
    const dimDetail =
      data.svgWidthAttr && data.svgHeightAttr && isJournalMode
        ? `${data.svgWidthAttr} × ${data.svgHeightAttr}`
        : `${background === 'transparent' ? 'transparent' : 'white'}${includeTitle ? ' · titled' : ''}`;
    showToast({
      message: 'Exported SVG vector figure',
      detail: `${filename} (${dimDetail})`,
    });
  };

  const handleExportPng = async (dpi: 300 | 600) => {
    if (exportingDpi !== null) return;
    setExportingDpi(dpi);

    const cleanBase = sanitizeFilename(baseFilename.replace(/\.svg$/i, ''));
    const suffix = isJournalMode ? `_${journalPreset}` : '';
    try {
      const data = await getSvgString(exportOptions);
      if (!data) return;
      const dims = getJournalExportDimensions(journalPreset, dpi, data.width, data.height);
      const { blob, pixelWidth, pixelHeight } = await renderSvgToPngBlob(
        data.svg,
        data.width,
        data.height,
        {
          scale: dpi === 600 ? 6 : 3,
          targetPixelWidth: dims.isPhysicalJournal ? dims.pixelWidth : undefined,
          targetPixelHeight: dims.isPhysicalJournal ? dims.pixelHeight : undefined,
          background,
        }
      );
      const filename = `${cleanBase}${suffix}_${dpi}dpi.png`;
      triggerBlobDownload(blob, filename);
      showToast({
        message: `Exported ${dpi} DPI PNG`,
        detail: `${filename} (${pixelWidth} × ${pixelHeight} px · ${background})`,
      });
    } catch {
      showToast({ message: 'PNG rasterization failed', tone: 'error' });
    } finally {
      setExportingDpi(null);
      setOpen(false);
    }
  };

  const handleExportCsv = () => {
    if (!csvExport) return;
    const csvText = buildCsvString(csvExport);
    const cleanBase = sanitizeFilename(csvExport.filename.replace(/\.csv$/i, ''));
    const filename = `${cleanBase}.csv`;
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    setOpen(false);
    showToast({
      message: 'Exported CSV data',
      detail: `${filename} (${csvExport.rows.length.toLocaleString()} rows)`,
    });
  };

  const handleCopyCsv = async () => {
    if (!csvExport) return;
    const csvText = buildCsvString(csvExport);
    try {
      await navigator.clipboard.writeText(csvText);
      setOpen(false);
      showToast({
        message: 'Copied CSV to clipboard',
        detail: `${csvExport.rows.length.toLocaleString()} rows ready to paste`,
      });
    } catch {
      setOpen(false);
      showToast({ message: 'Clipboard copy blocked by browser', tone: 'error' });
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="export-plot-btn"
        title="Export publication figure or processed data"
        className={`h-6 px-2 text-[11px] font-medium inline-flex items-center gap-1 rounded-[var(--radius-control)] border transition-colors whitespace-nowrap ${
          open
            ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border-[var(--border-control)] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-transparent hover:bg-[var(--bg-hover)] border-[var(--border-hairline)]'
        }`}
      >
        <Download className="w-3 h-3" aria-hidden="true" />
        <span>Export</span>
        <ChevronDown className="w-3 h-3 opacity-75" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          data-testid="export-plot-menu"
          className="absolute right-0 top-7 z-30 w-64 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-lg py-1.5"
        >
          {/* Active Journal Preset Dimension Summary */}
          {isJournalMode && (
            <div className="px-2.5 pb-1.5 mb-1 border-b border-[var(--border-hairline)] text-[10.5px] text-[var(--ink-secondary)] flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--ink-primary)] truncate">
                {presetSpec.shortLabel}
              </span>
              <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums shrink-0">
                {previewPhys600.svgWidthAttr} × {previewPhys600.svgHeightAttr}
              </span>
            </div>
          )}

          {/* Compact Figure Options */}
          <div className="px-2.5 pb-1.5 mb-1 border-b border-[var(--border-hairline)] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-muted)]">
                Background
              </span>
              <div
                role="radiogroup"
                aria-label="Export background"
                className="inline-flex items-center bg-[var(--bg-track)] p-[2px] rounded-[var(--radius-control)]"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={background === 'white'}
                  onClick={() => setBackground('white')}
                  className={`px-1.5 py-0.5 text-[10px] rounded-[3px] transition-colors ${
                    background === 'white'
                      ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] font-medium border border-[var(--border-control)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
                  }`}
                >
                  White
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={background === 'transparent'}
                  onClick={() => setBackground('transparent')}
                  className={`px-1.5 py-0.5 text-[10px] rounded-[3px] transition-colors ${
                    background === 'transparent'
                      ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] font-medium border border-[var(--border-control)] shadow-[0_1px_1px_rgba(0,0,0,0.04)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] border border-transparent'
                  }`}
                >
                  Transparent
                </button>
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
              <span className="text-[11px] text-[var(--ink-secondary)]">Include title header</span>
              <input
                type="checkbox"
                checked={includeTitle}
                onChange={(e) => setIncludeTitle(e.target.checked)}
                aria-label="Include chart title in export"
                className="h-3.5 w-3.5 rounded border-[var(--border-control)] accent-[var(--cta-bg)]"
              />
            </label>
          </div>

          <button
            type="button"
            role="menuitem"
            data-testid="export-svg-btn"
            onClick={handleExportSvg}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] transition-colors flex items-start gap-2"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                SVG Vector
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5">
                {isJournalMode
                  ? `Exact print ${previewPhys600.svgWidthAttr} × ${previewPhys600.svgHeightAttr} · Illustrator ready`
                  : 'Embedded fonts + legend · Illustrator ready'}
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="export-png-600-btn"
            disabled={exportingDpi !== null}
            onClick={() => handleExportPng(600)}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] disabled:opacity-50 transition-colors flex items-start gap-2"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--ink-primary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                {exportingDpi === 600 ? 'Rendering 600 DPI…' : 'PNG 600 DPI (Journal)'}
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5 font-mono tabular-nums">
                {isJournalMode
                  ? previewPhys600.summaryLabel
                  : `6× high-res · ${background === 'white' ? 'white #FFFFFF' : 'transparent'}`}
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="export-png-300-btn"
            disabled={exportingDpi !== null}
            onClick={() => handleExportPng(300)}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] disabled:opacity-50 transition-colors flex items-start gap-2"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                {exportingDpi === 300 ? 'Rendering 300 DPI…' : 'PNG 300 DPI'}
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5 font-mono tabular-nums">
                {isJournalMode
                  ? previewPhys300.summaryLabel
                  : `3× scale · ${background === 'white' ? 'white #FFFFFF' : 'transparent alpha'}`}
              </div>
            </div>
          </button>

          {csvExport && (
            <>
              <div className="my-1 border-t border-[var(--border-hairline)]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleExportCsv}
                className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] transition-colors flex items-start gap-2"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                    CSV Data
                  </div>
                  <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5">
                    Processed curve &amp; fitted model
                  </div>
                </div>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={handleCopyCsv}
                className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] transition-colors flex items-start gap-2"
              >
                <ClipboardCopy className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                    Copy CSV
                  </div>
                  <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5">
                    Copy tabular data to clipboard
                  </div>
                </div>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
