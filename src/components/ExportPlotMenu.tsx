import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileCode2, FileSpreadsheet, Image as ImageIcon } from 'lucide-react';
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
    const filename = csvExport.filename.endsWith('.csv')
      ? csvExport.filename
      : `${csvExport.filename}.csv`;
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    setOpen(false);
    showToast({
      message: 'Exported CSV data',
      detail: `${filename} (${csvExport.rows.length.toLocaleString()} rows)`,
    });
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Export figure or processed data"
        className={`h-6 px-2 text-[11px] font-medium inline-flex items-center gap-1 rounded border transition-colors ${
          open
            ? 'bg-white text-[#141413] border-[#D4D4CE] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
            : 'text-[#575753] hover:text-[#141413] bg-transparent hover:bg-[#F3F3EF] border-[#E4E4E0]'
        }`}
      >
        <Download className="w-3 h-3" />
        <span>Export</span>
        <ChevronDown className="w-3 h-3 opacity-75" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-7 z-30 w-52 bg-white border border-[#D4D4CE] rounded-[4px] shadow-lg py-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleExportSvg}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[#F7F7F5] transition-colors flex items-start gap-2"
          >
            <FileCode2 className="w-3.5 h-3.5 text-[#575753] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#141413] leading-tight">SVG Vector</div>
              <div className="text-[10px] text-[#8E8E88] leading-tight mt-0.5">
                Editable in Illustrator / Inkscape
              </div>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={exportingPng}
            onClick={handleExportPng}
            className="w-full px-2.5 py-1.5 text-left hover:bg-[#F7F7F5] disabled:opacity-50 transition-colors flex items-start gap-2"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#575753] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#141413] leading-tight">
                {exportingPng ? 'Rendering PNG…' : 'PNG High-Res (300 DPI)'}
              </div>
              <div className="text-[10px] text-[#8E8E88] leading-tight mt-0.5">
                3× scale on pure white canvas
              </div>
            </div>
          </button>

          {csvExport && (
            <>
              <div className="my-1 border-t border-[#E4E4E0]" />
              <button
                type="button"
                role="menuitem"
                onClick={handleExportCsv}
                className="w-full px-2.5 py-1.5 text-left hover:bg-[#F7F7F5] transition-colors flex items-start gap-2"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#575753] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-[#141413] leading-tight">CSV Data</div>
                  <div className="text-[10px] text-[#8E8E88] leading-tight mt-0.5">
                    Processed curve &amp; fitted model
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
