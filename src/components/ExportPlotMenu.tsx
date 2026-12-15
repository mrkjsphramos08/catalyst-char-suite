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

export interface PlotCsvExportConfig {
  filename: string;
  metadata?: Array<[string, string]>;
  headers: string[];
  rows: (string | number)[][];
}

interface ExportPlotMenuProps {
  baseFilename: string;
  getSvgString: () => { svg: string; width: number; height: number } | null;
  csvExport?: PlotCsvExportConfig;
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
}) => {
  const [open, setOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { showToast } = useToast();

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

  const handleExportSvg = () => {
    const data = getSvgString();
    if (!data) return;
    const cleanBase = baseFilename.replace(/\.svg$/i, '');
    const filename = `${cleanBase}.svg`;
    const blob = new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    setOpen(false);
    showToast({ message: 'Exported SVG vector figure', detail: filename });
  };

  const handleExportPng = () => {
    const data = getSvgString();
    if (!data || exportingPng) return;
    setExportingPng(true);

    const cleanBase = baseFilename.replace(/\.svg$/i, '');
    const scale = 3; // 300 DPI publication-grade raster export
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(data.width * scale));
    canvas.height = Math.max(1, Math.round(data.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setExportingPng(false);
      return;
    }

    const svgBlob = new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (pngBlob) => {
          setExportingPng(false);
          setOpen(false);
          if (!pngBlob) {
            showToast({ message: 'PNG export failed', tone: 'error' });
            return;
          }
          const filename = `${cleanBase}_300dpi.png`;
          triggerBlobDownload(pngBlob, filename);
          showToast({
            message: 'Exported 300 DPI PNG',
            detail: `${filename} (${canvas.width} × ${canvas.height} px)`,
          });
        },
        'image/png',
        1.0
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setExportingPng(false);
      setOpen(false);
      showToast({ message: 'PNG rasterization failed', tone: 'error' });
    };
    img.src = url;
  };

  const handleExportCsv = () => {
    if (!csvExport) return;
    const csvText = buildCsvString(csvExport);
    const filename = csvExport.filename.endsWith('.csv')
      ? csvExport.filename
      : `${csvExport.filename}.csv`;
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
        title="Export figure or processed data"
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
          className="absolute right-0 top-7 z-30 w-56 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-lg py-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleExportSvg}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] transition-colors flex items-start gap-2"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                SVG Vector
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5">
                Editable in Illustrator / Inkscape
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={exportingPng}
            onClick={handleExportPng}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[var(--bg-inspector)] disabled:opacity-50 transition-colors flex items-start gap-2"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--ink-secondary)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[var(--ink-primary)] leading-tight">
                {exportingPng ? 'Rendering PNG…' : 'PNG 300 DPI'}
              </div>
              <div className="text-[10px] text-[var(--ink-muted)] leading-tight mt-0.5">
                3× scale on pure white canvas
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
