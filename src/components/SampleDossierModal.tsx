import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  Layers,
  Printer,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from './ToastProvider';
import { DossierFigureThumbnail } from './DossierFigureThumbnail';
import {
  buildSampleDossierReport,
  type DossierActionTarget,
} from '../utils/dossierReport';
import { dossierToCsv, dossierToMarkdown } from '../utils/dossierExport';
import { exportPublicationFigurePack } from '../utils/dossierFigurePack';
import { sanitizeSampleFilename } from '../utils/workspace';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface SampleDossierModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (target: DossierActionTarget) => void;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const SampleDossierModal: React.FC<SampleDossierModalProps> = ({
  open,
  onClose,
  onNavigate,
}) => {
  const { sampleMetadata, modules, derived, figureStyles, updateSampleMetadata } = useWorkspace();
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const [includeFigures, setIncludeFigures] = useState(true);
  const [includeMethods, setIncludeMethods] = useState(true);
  const [packMenuOpen, setPackMenuOpen] = useState(false);
  const [exportingPack, setExportingPack] = useState<'svg' | 'png600' | null>(null);
  const packMenuRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap({ containerRef: modalRef, isOpen: open, onClose });

  useEffect(() => {
    if (!packMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (packMenuRef.current && !packMenuRef.current.contains(e.target as Node)) {
        setPackMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [packMenuOpen]);

  const report = useMemo(
    () => buildSampleDossierReport({ sampleMetadata, modules }, derived),
    [sampleMetadata, modules, derived]
  );

  if (!open) return null;

  const handleCopyMarkdown = async () => {
    const md = dossierToMarkdown(report, { includeMethods });
    const ok = await copyTextSafe(md);
    if (ok) {
      setCopied(true);
      showToast({
        message: 'Copied Markdown Dossier to clipboard',
        detail: `${report.sampleMetadata.sampleName} · 5 characterization pillars`,
      });
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportCsv = () => {
    const csv = dossierToCsv(report);
    const filename = `${sanitizeSampleFilename(report.sampleMetadata.sampleName)}-dossier.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast({ message: 'Exported Dossier CSV', detail: filename });
  };

  const handlePrint = () => {
    window.print();
  };

  const handleExportFigurePack = async (format: 'svg' | 'png600') => {
    setPackMenuOpen(false);
    setExportingPack(format);
    try {
      const files = await exportPublicationFigurePack(
        format,
        modules,
        derived,
        figureStyles,
        report.sampleMetadata.sampleName
      );
      showToast({
        message: `Exported ${files.length} publication figures (${format === 'svg' ? 'Vector SVG' : '600 DPI PNG'})`,
        detail: `${files[0]} … ${files[files.length - 1]}`,
      });
    } catch {
      showToast({
        message: 'Publication Figure Pack export failed',
        detail: 'Try exporting individual figures from each tab.',
      });
    } finally {
      setExportingPack(null);
    }
  };

  const handleNotRunNavigate = (target?: DossierActionTarget) => {
    if (!target) return;
    if (onNavigate) {
      onNavigate(target);
    } else {
      onClose();
    }
  };

  return (
    <div
      className="print-dossier-backdrop fixed inset-0 z-50 flex items-start justify-center bg-black/40 overflow-y-auto p-4 sm:p-6 print:static print:inset-auto print:block print:bg-[var(--bg-canvas)] print:p-0 print:overflow-visible"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="sample-dossier-backdrop"
    >
      <div
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-modal-title"
        data-testid="sample-dossier-modal"
        className="print-dossier-sheet w-full max-w-5xl bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-xl overflow-hidden my-2 flex flex-col max-h-[90vh] print:my-0 print:max-w-none print:max-h-none print:border-0 print:shadow-none print:rounded-none print:overflow-visible focus:outline-none"
      >
        {/* Sticky Report Toolbar */}
        <header className="no-print shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2
              id="dossier-modal-title"
              className="text-sm font-semibold tracking-tight text-[var(--ink-primary)] truncate"
            >
              Sample Characterization Dossier
            </h2>
            <span
              data-testid="dossier-version-pill"
              className="px-1.5 py-0.5 text-[10px] font-mono font-medium text-[var(--ink-secondary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] whitespace-nowrap"
            >
              {report.softwareVersion}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Compact Report View / Print Options */}
            <div className="hidden md:flex items-center gap-3 pr-2 mr-1 border-r border-[var(--border-hairline)] text-[11px] text-[var(--ink-secondary)]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeFigures}
                  onChange={(e) => setIncludeFigures(e.target.checked)}
                  className="h-3.5 w-3.5 rounded-[var(--radius-control)] border-[var(--border-control)]"
                />
                <span>Include Figures</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeMethods}
                  onChange={(e) => setIncludeMethods(e.target.checked)}
                  className="h-3.5 w-3.5 rounded-[var(--radius-control)] border-[var(--border-control)]"
                />
                <span>Include Methods &amp; Params</span>
              </label>
            </div>

            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check
                    className="w-3.5 h-3.5 text-[var(--status-pass)]"
                    aria-hidden="true"
                  />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy
                    className="w-3.5 h-3.5 text-[var(--ink-secondary)]"
                    aria-hidden="true"
                  />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
            >
              <Download
                className="w-3.5 h-3.5 text-[var(--ink-secondary)]"
                aria-hidden="true"
              />
              <span>Export CSV</span>
            </button>

            {/* Publication Figure Pack Dropdown */}
            <div ref={packMenuRef} className="relative">
              <button
                type="button"
                disabled={exportingPack !== null}
                onClick={() => setPackMenuOpen((v) => !v)}
                aria-expanded={packMenuOpen}
                aria-haspopup="menu"
                data-testid="dossier-figure-pack-btn"
                className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--ink-secondary)]" aria-hidden="true" />
                <span>
                  {exportingPack === 'png600'
                    ? 'Rendering 600 DPI…'
                    : exportingPack === 'svg'
                      ? 'Exporting SVG…'
                      : 'Figure Pack'}
                </span>
                <ChevronDown className="w-3 h-3 text-[var(--ink-muted)]" aria-hidden="true" />
              </button>
              {packMenuOpen && (
                <div
                  role="menu"
                  aria-label="Publication Figure Pack export options"
                  data-testid="dossier-figure-pack-menu"
                  className="absolute right-0 top-8 z-50 w-60 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] shadow-lg py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dossier-export-all-svg"
                    onClick={() => handleExportFigurePack('svg')}
                    className="w-full text-left px-3 py-1.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] flex flex-col"
                  >
                    <span className="font-medium">Export All 5 Figures (SVG)</span>
                    <span className="text-[10px] text-[var(--ink-muted)]">
                      Panels (a)–(e) · physical journal dimensions
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="dossier-export-all-png600"
                    onClick={() => handleExportFigurePack('png600')}
                    className="w-full text-left px-3 py-1.5 text-xs text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)] flex flex-col border-t border-[var(--border-hairline)]"
                  >
                    <span className="font-medium">Export All 5 Figures (600 DPI PNG)</span>
                    <span className="text-[10px] text-[var(--ink-muted)]">
                      Publication raster pack · active per-tab styles
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print / Save PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Sample Dossier"
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Scrollable / Printable Document Sheet */}
        <div className="px-6 py-5 space-y-5 overflow-y-auto print:overflow-visible print:max-h-none print:px-0 print:py-0">
          {/* Print-Only Archival Masthead */}
          <div className="hidden print:flex items-baseline justify-between border-b-2 border-[var(--ink-primary)] pb-2 mb-3">
            <div>
              <div className="text-base font-semibold tracking-tight text-[var(--ink-primary)]">
                PhaseLab — Sample Characterization Dossier
              </div>
              <div className="text-[11px] font-mono text-[var(--ink-secondary)]">
                {report.sampleMetadata.sampleName}
                {report.sampleMetadata.formula ? ` · ${report.sampleMetadata.formula}` : ''}
                {report.sampleMetadata.operator ? ` · Operator: ${report.sampleMetadata.operator}` : ''}
              </div>
            </div>
            <div className="text-right text-[10px] font-mono text-[var(--ink-secondary)]">
              <div>{report.sampleMetadata.date}</div>
              <div>{report.softwareVersion}</div>
            </div>
          </div>

          {/* Mixed-Material & Demo Preset Warning Banner */}
          {report.mixedMaterial.isMixed && report.mixedMaterial.warningMessage && (
            <div
              role="alert"
              data-testid="dossier-mixed-warning"
              className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-control)] border border-l-[3px] text-xs leading-relaxed break-inside-avoid"
              style={{
                backgroundColor:
                  'color-mix(in srgb, var(--status-warn) 6%, var(--bg-canvas))',
                borderColor:
                  'color-mix(in srgb, var(--status-warn) 35%, var(--border-control))',
                borderLeftColor: 'var(--status-warn)',
              }}
            >
              <AlertTriangle
                className="w-4 h-4 text-[var(--status-warn)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="text-[var(--ink-primary)]">
                <span className="font-semibold text-[var(--status-warn)]">
                  Mixed-Material Notice:{' '}
                </span>
                <span>{report.mixedMaterial.warningMessage}</span>
              </div>
            </div>
          )}

          {/* Clean 4-Column Sample Metadata Grid + Notes */}
          <section
            aria-label="Sample Metadata"
            className="space-y-3 pb-4 border-b border-[var(--border-hairline)] break-inside-avoid"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)] bg-[var(--bg-subtle)]">
              <label className="block px-3 py-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Sample Name
                </span>
                <input
                  type="text"
                  aria-label="Dossier Sample Name"
                  value={sampleMetadata.sampleName}
                  onChange={(e) => updateSampleMetadata({ sampleName: e.target.value })}
                  placeholder="e.g., LiCoO2-800C"
                  className="print:hidden w-full h-7 px-2 text-xs font-semibold text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] focus:outline-none focus:border-[var(--cta-bg)]"
                />
                <span className="hidden print:block text-xs font-semibold text-[var(--ink-primary)]">
                  {report.sampleMetadata.sampleName}
                </span>
              </label>

              <label className="block px-3 py-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Chemical Formula
                </span>
                <input
                  type="text"
                  aria-label="Chemical Formula"
                  value={sampleMetadata.formula}
                  onChange={(e) => updateSampleMetadata({ formula: e.target.value })}
                  placeholder="e.g., LiCoO2, PtCu/SiO2"
                  className="print:hidden w-full h-7 px-2 text-xs font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] focus:outline-none focus:border-[var(--cta-bg)]"
                />
                <span className="hidden print:block text-xs font-mono text-[var(--ink-primary)]">
                  {report.sampleMetadata.formula.trim() || 'Not specified'}
                </span>
              </label>

              <label className="block px-3 py-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Operator
                </span>
                <input
                  type="text"
                  aria-label="Operator"
                  value={sampleMetadata.operator ?? ''}
                  onChange={(e) => updateSampleMetadata({ operator: e.target.value })}
                  placeholder="e.g., Dr. M. Curie"
                  className="print:hidden w-full h-7 px-2 text-xs text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] focus:outline-none focus:border-[var(--cta-bg)]"
                />
                <span className="hidden print:block text-xs text-[var(--ink-primary)]">
                  {report.sampleMetadata.operator.trim() || 'Not specified'}
                </span>
              </label>

              <label className="block px-3 py-2">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Date (ISO)
                </span>
                <input
                  type="date"
                  aria-label="Characterization Date"
                  value={sampleMetadata.date}
                  onChange={(e) => updateSampleMetadata({ date: e.target.value })}
                  className="print:hidden w-full h-7 px-2 text-xs font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] focus:outline-none focus:border-[var(--cta-bg)]"
                />
                <span className="hidden print:block text-xs font-mono text-[var(--ink-primary)]">
                  {report.sampleMetadata.date}
                </span>
              </label>
            </div>

            <label className="block">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                Characterization Notes
              </span>
              <textarea
                aria-label="Characterization Notes"
                rows={2}
                value={sampleMetadata.notes}
                onChange={(e) => updateSampleMetadata({ notes: e.target.value })}
                placeholder="Synthesis route, calcination temperature, atmosphere, batch notes..."
                className="print:hidden w-full px-2.5 py-1.5 text-xs text-[var(--ink-primary)] bg-[var(--bg-subtle)] border border-[var(--border-control)] rounded-[var(--radius-control)] focus:outline-none focus:border-[var(--cta-bg)] focus:bg-[var(--bg-canvas)] resize-y"
              />
              {sampleMetadata.notes.trim() ? (
                <p className="hidden print:block text-xs text-[var(--ink-primary)] whitespace-pre-wrap leading-relaxed">
                  {sampleMetadata.notes}
                </p>
              ) : (
                <p className="hidden print:block text-[11px] italic text-[var(--ink-muted)]">
                  No synthesis or batch notes recorded.
                </p>
              )}
            </label>
          </section>

          {/* 5 Pillar Sections */}
          <div className="space-y-4">
            {report.sections.map((section) => {
              const isUploaded = section.sourceType === 'uploaded';
              return (
                <section
                  key={section.moduleId}
                  data-testid={`dossier-section-${section.moduleId}`}
                  className="border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden bg-[var(--bg-canvas)] break-inside-avoid"
                >
                  {/* Section Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                      {section.title}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      <span className="text-[var(--ink-secondary)] font-medium">
                        {section.datasetName}
                      </span>
                      <span
                        data-testid={`dossier-source-badge-${section.moduleId}`}
                        className="px-1.5 py-0.5 text-[10px] font-medium rounded-[var(--radius-control)] border whitespace-nowrap"
                        style={
                          isUploaded
                            ? {
                                color: 'var(--status-pass)',
                                borderColor:
                                  'color-mix(in srgb, var(--status-pass) 35%, var(--border-control))',
                                backgroundColor:
                                  'color-mix(in srgb, var(--status-pass) 7%, var(--bg-canvas))',
                              }
                            : {
                                color: 'var(--status-warn)',
                                borderColor:
                                  'color-mix(in srgb, var(--status-warn) 40%, var(--border-control))',
                                backgroundColor:
                                  'color-mix(in srgb, var(--status-warn) 7%, var(--bg-canvas))',
                              }
                        }
                      >
                        {section.sourceBadgeLabel}
                      </span>
                    </div>
                  </div>

                  {/* Body: Optional Vector Figure Thumbnail + Clean Parameter Table */}
                  <div
                    className={
                      includeFigures
                        ? 'grid grid-cols-1 lg:grid-cols-[260px_1fr] print:block divide-y lg:divide-y-0 lg:divide-x print:divide-x-0 divide-[var(--border-hairline)]'
                        : ''
                    }
                  >
                    {includeFigures && (
                      <div className="p-3 bg-[var(--bg-subtle)] print:bg-[var(--bg-canvas)] print:pb-2 print:border-b print:border-[var(--border-hairline)]">
                        <div className="print:max-w-[260px]">
                          <DossierFigureThumbnail
                            moduleId={section.moduleId}
                            caption={section.figureCaption}
                            modules={modules}
                            derived={derived}
                          />
                        </div>
                      </div>
                    )}

                    <div className="overflow-x-auto print:overflow-visible">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--ink-muted)] bg-[var(--bg-canvas)]">
                            <th className="py-1.5 pl-4 pr-3 font-medium">Parameter</th>
                            <th className="py-1.5 px-3 font-medium">Value</th>
                            <th className="py-1.5 px-2 font-medium text-right w-16">Unit</th>
                            {includeMethods && (
                              <th className="py-1.5 pl-3 pr-4 font-medium">Method / Model</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {section.rows.map((row) => (
                            <tr
                              key={row.id}
                              className="hover:bg-[var(--bg-subtle)] print:hover:bg-transparent"
                            >
                              <td className="py-1.5 pl-4 pr-3 text-[var(--ink-primary)] font-medium align-top">
                                {row.parameter}
                              </td>
                              <td className="py-1.5 px-3 font-mono tabular-nums text-[var(--ink-primary)] align-top">
                                {row.status === 'ok' && row.value !== null ? (
                                  <div className="space-y-0.5">
                                    <span>
                                      {row.value}
                                      {row.uncertainty && (
                                        <span className="text-[var(--ink-secondary)] ml-1">
                                          {row.uncertainty}
                                        </span>
                                      )}
                                    </span>
                                    {row.note && (
                                      <div className="text-[10px] font-sans text-[var(--status-warn)]">
                                        {row.note}
                                      </div>
                                    )}
                                  </div>
                                ) : row.status === 'not_applicable' ? (
                                  <span
                                    data-testid={`dossier-na-${row.id}`}
                                    className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-sans text-[var(--ink-muted)]"
                                  >
                                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-[var(--radius-control)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--ink-secondary)]">
                                      N/A
                                    </span>
                                    {row.note && <span>— {row.note}</span>}
                                  </span>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      data-testid={`dossier-not-run-${row.id}`}
                                      onClick={() => handleNotRunNavigate(row.actionTarget)}
                                      className="no-print inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors"
                                    >
                                      <span>Not run</span>
                                      <ArrowRight className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                    <span className="hidden print:inline font-mono text-[11px] text-[var(--ink-muted)]">
                                      Not run
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="py-1.5 px-2 text-right font-mono text-[11px] text-[var(--ink-secondary)] align-top whitespace-nowrap">
                                {row.unit}
                              </td>
                              {includeMethods && (
                                <td className="py-1.5 pl-3 pr-4 text-[11px] text-[var(--ink-secondary)] align-top">
                                  {row.method}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Appendices A & B (toggled via Include Methods & Params) */}
          {includeMethods && (
            <div className="space-y-4 pt-2 border-t border-[var(--border-hairline)]">
              {/* Appendix A — Methods & Equations */}
              <section
                data-testid="dossier-appendix-a"
                className="border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden bg-[var(--bg-canvas)]"
              >
                <div className="px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                    Appendix A — Analytical Methods &amp; Equations
                  </h3>
                </div>
                <div className="p-4 grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-3">
                  {report.appendixEquations.map((group) => (
                    <div
                      key={group.moduleId}
                      className="p-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] space-y-2 break-inside-avoid"
                    >
                      <h4 className="text-[11px] font-semibold text-[var(--ink-primary)]">
                        {group.title}
                      </h4>
                      <div className="space-y-1.5">
                        {group.items.map((eq) => (
                          <div key={eq.name} className="space-y-0.5">
                            <div className="text-[11px] font-medium text-[var(--ink-primary)]">
                              {eq.name}
                            </div>
                            <div className="px-2 py-1 text-[10.5px] font-mono text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-x-auto">
                              {eq.formula}
                            </div>
                            <p className="text-[10.5px] text-[var(--ink-secondary)] leading-snug">
                              {eq.notes}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Appendix B — Reproducibility Parameter Snapshot */}
              <section
                data-testid="dossier-appendix-b"
                className="border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden bg-[var(--bg-canvas)] break-inside-avoid"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                    Appendix B — Reproducibility Parameter Snapshot
                  </h3>
                  <span className="text-[10px] font-mono text-[var(--ink-muted)]">
                    {report.softwareVersion} · {report.generatedAt.slice(0, 19).replace('T', ' ')} UTC
                  </span>
                </div>
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] text-[10px] uppercase tracking-wider text-[var(--ink-muted)] bg-[var(--bg-canvas)]">
                        <th className="py-1.5 pl-4 pr-3 font-medium w-24">Module</th>
                        <th className="py-1.5 px-3 font-medium w-56">Parameter</th>
                        <th className="py-1.5 pl-3 pr-4 font-medium">Active Setting</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {report.reproducibilityParams.map((item) => (
                        <tr key={`${item.moduleId}-${item.key}`}>
                          <td className="py-1 pl-4 pr-3 font-mono font-medium text-[var(--ink-secondary)]">
                            {item.moduleLabel}
                          </td>
                          <td className="py-1 px-3 text-[var(--ink-primary)] font-medium">
                            {item.key}
                          </td>
                          <td className="py-1 pl-3 pr-4 font-mono text-[var(--ink-secondary)]">
                            {item.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
