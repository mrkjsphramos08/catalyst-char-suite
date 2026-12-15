import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Printer, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildDossierRows,
  formatDossierCsv,
  formatDossierMarkdown,
  sanitizeSampleFilename,
  type DossierRow,
  type ModuleId,
} from '../utils/workspace';

interface SampleDossierModalProps {
  open: boolean;
  onClose: () => void;
}

const PILLAR_ORDER: Array<{ id: ModuleId; title: string }> = [
  { id: 'xrd', title: '1. Crystal Structure — XRD' },
  { id: 'raman', title: '2. Vibrational & Defect Structure — Raman' },
  { id: 'ftir', title: '3. Surface Functional Groups — FTIR' },
  { id: 'tauc', title: '4. Electronic Band Structure — UV-Vis / Tauc' },
  { id: 'bet', title: '5. Textural & Pore Properties — BET Physisorption' },
];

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

export const SampleDossierModal: React.FC<SampleDossierModalProps> = ({ open, onClose }) => {
  const { sampleMetadata, kpis, updateSampleMetadata } = useWorkspace();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const rowsByPillar = useMemo(() => {
    const allRows = buildDossierRows(kpis);
    const grouped: Record<ModuleId, DossierRow[]> = {
      xrd: [],
      raman: [],
      ftir: [],
      tauc: [],
      bet: [],
    };
    for (const row of allRows) {
      grouped[row.moduleId].push(row);
    }
    return grouped;
  }, [kpis]);

  if (!open) return null;

  const handleCopyMarkdown = async () => {
    const md = formatDossierMarkdown(sampleMetadata, kpis);
    const ok = await copyTextSafe(md);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportCsv = () => {
    const csv = formatDossierCsv(sampleMetadata, kpis);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeSampleFilename(sampleMetadata.sampleName)}-dossier.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#141413]/45 overflow-y-auto p-4 sm:p-6 print:static print:inset-auto print:bg-white print:p-0 print:overflow-visible"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="sample-dossier-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dossier-modal-title"
        data-testid="sample-dossier-modal"
        className="print-dossier-sheet w-full max-w-5xl bg-white border border-[#D4D4CE] rounded shadow-lg overflow-hidden my-2 print:my-0 print:max-w-none print:border-0 print:shadow-none print:rounded-none"
      >
        {/* Top Modal Action Bar */}
        <div className="no-print flex items-center justify-between gap-4 px-5 py-3 bg-[#FAFAF9] border-b border-[#E4E4E0]">
          <div className="min-w-0">
            <h2
              id="dossier-modal-title"
              className="text-sm font-semibold tracking-tight text-[#141413] truncate"
            >
              Sample Characterization Dossier
            </h2>
            <p className="text-[11px] font-mono text-[#575753] truncate">
              5-pillar summary · XRD, Raman, FTIR, UV-Vis / Tauc &amp; BET
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print / Save PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Sample Dossier"
              className="p-1.5 text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC] rounded transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Printable Document Body */}
        <div className="px-6 py-5 space-y-5 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible print:px-0 print:py-0">
          {/* Print-Only Archival Masthead */}
          <div className="hidden print:flex items-baseline justify-between border-b-2 border-[#141413] pb-2 mb-3">
            <div>
              <div className="text-lg font-semibold tracking-tight text-[#141413]">
                PhaseLab — Sample Characterization Dossier
              </div>
              <div className="text-xs font-mono text-[#575753]">
                {sampleMetadata.sampleName}
                {sampleMetadata.formula ? ` · ${sampleMetadata.formula}` : ''}
              </div>
            </div>
            <div className="text-xs font-mono text-[#575753]">{sampleMetadata.date}</div>
          </div>

          {/* Editable Sample Metadata & Notes */}
          <section className="space-y-3 pb-4 border-b border-[#E4E4E0]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#575753] mb-1">
                  Sample Name
                </span>
                <input
                  type="text"
                  aria-label="Dossier Sample Name"
                  value={sampleMetadata.sampleName}
                  onChange={(e) => updateSampleMetadata({ sampleName: e.target.value })}
                  placeholder="e.g., LiCoO2-800C"
                  className="w-full h-8 px-2.5 text-sm font-semibold text-[#141413] bg-[#FAFAF9] border border-[#D4D4CE] rounded focus:outline-none focus:border-[#18181B] focus:bg-white print:border-0 print:bg-transparent print:px-0 print:h-auto"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#575753] mb-1">
                  Chemical Formula
                </span>
                <input
                  type="text"
                  aria-label="Chemical Formula"
                  value={sampleMetadata.formula}
                  onChange={(e) => updateSampleMetadata({ formula: e.target.value })}
                  placeholder="e.g., LiCoO2, PtCu/SiO2"
                  className="w-full h-8 px-2.5 text-sm font-mono text-[#141413] bg-[#FAFAF9] border border-[#D4D4CE] rounded focus:outline-none focus:border-[#18181B] focus:bg-white print:border-0 print:bg-transparent print:px-0 print:h-auto"
                />
              </label>

              <label className="block">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#575753] mb-1">
                  Characterization Date
                </span>
                <input
                  type="date"
                  aria-label="Characterization Date"
                  value={sampleMetadata.date}
                  onChange={(e) => updateSampleMetadata({ date: e.target.value })}
                  className="w-full h-8 px-2.5 text-sm font-mono text-[#141413] bg-[#FAFAF9] border border-[#D4D4CE] rounded focus:outline-none focus:border-[#18181B] focus:bg-white print:border-0 print:bg-transparent print:px-0 print:h-auto"
                />
              </label>
            </div>

            <label className="block">
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#575753] mb-1">
                Characterization Notes
              </span>
              <textarea
                aria-label="Characterization Notes"
                rows={2}
                value={sampleMetadata.notes}
                onChange={(e) => updateSampleMetadata({ notes: e.target.value })}
                placeholder="Synthesis route, calcination temperature, atmosphere, batch notes..."
                className="w-full px-2.5 py-1.5 text-xs text-[#141413] bg-[#FAFAF9] border border-[#D4D4CE] rounded focus:outline-none focus:border-[#18181B] focus:bg-white resize-y print:hidden"
              />
              {sampleMetadata.notes.trim() && (
                <p className="hidden print:block text-xs text-[#141413] whitespace-pre-wrap leading-relaxed">
                  {sampleMetadata.notes}
                </p>
              )}
            </label>
          </section>

          {/* Structured 5-Pillar Results Table */}
          <div className="space-y-4">
            {PILLAR_ORDER.map((pillar) => {
              const rows = rowsByPillar[pillar.id];
              const datasetLabel = rows[0]?.dataset ?? '—';
              const sourceType = rows[0]?.source ?? 'preset';
              const isUploaded = sourceType === 'uploaded';

              return (
                <section
                  key={pillar.id}
                  data-testid={`dossier-section-${pillar.id}`}
                  className="border border-[#E4E4E0] rounded overflow-hidden break-inside-avoid"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#FAFAF9] border-b border-[#E4E4E0]">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#141413]">
                      {pillar.title}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] font-mono">
                      <span className="text-[#575753]">{datasetLabel}</span>
                      <span aria-hidden="true" className="text-[#D4D4CE]">
                        ·
                      </span>
                      <span className={isUploaded ? 'text-[#141413] font-medium' : 'text-[#8A8A84]'}>
                        {isUploaded ? 'Uploaded Data' : 'Built-in Preset'}
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E4E4E0] text-[10px] uppercase tracking-wider text-[#8A8A84] bg-white">
                          <th className="py-1.5 pl-4 pr-3 font-medium w-[34%]">Parameter</th>
                          <th className="py-1.5 px-3 font-medium w-[32%]">Value</th>
                          <th className="py-1.5 px-3 font-medium w-[10%]">Unit</th>
                          <th className="py-1.5 pl-3 pr-4 font-medium text-right w-[24%]">
                            Dataset / Source
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E0]">
                        {rows.map((row) => (
                          <tr key={`${row.moduleId}-${row.parameter}`} className="hover:bg-[#FAFAF9]">
                            <td className="py-1.5 pl-4 pr-3 text-[#141413] font-medium">
                              {row.parameter}
                            </td>
                            <td className="py-1.5 px-3 font-mono tabular-nums text-[#141413]">
                              {row.value}
                            </td>
                            <td className="py-1.5 px-3 font-mono text-[11px] text-[#575753]">
                              {row.unit}
                            </td>
                            <td className="py-1.5 pl-3 pr-4 text-right text-[11px] font-mono text-[#575753]">
                              <span>{row.dataset}</span>
                              <span className="mx-1 text-[#D4D4CE]" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={
                                  row.source === 'uploaded'
                                    ? 'text-[#141413] font-medium'
                                    : 'text-[#8A8A84]'
                                }
                              >
                                {row.source === 'uploaded' ? 'Uploaded' : 'Preset'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
