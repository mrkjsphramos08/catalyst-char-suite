import React, { useState } from 'react';
import { ExternalLink, Layers, Loader2, Search, Upload } from 'lucide-react';
import {
  buildNistWebBookSearchUrl,
  fetchNistJcamp,
  searchNistIr,
  type NistIrSearchResult,
} from '../services/nist';
import type { JcampSpectrum } from '../math/jcamp';
import { SidebarSection } from './ControlPrimitives';

const QUICK_NIST_CHIPS = ['Acetone', 'Ethanol', 'Acetic Acid', 'Benzene'] as const;

interface NistReferencePanelProps {
  datasetCount: number;
  maxDatasets?: number;
  onLoadPrimary: (entry: NistIrSearchResult, spectrum: JcampSpectrum) => void;
  onOverlaySpectrum: (entry: NistIrSearchResult, spectrum: JcampSpectrum) => void;
}

function renderFormulaWithSubscripts(formula: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /([A-Za-z)\]])([0-9]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(formula)) !== null) {
    if (match.index > lastIndex) {
      parts.push(formula.slice(lastIndex, match.index));
    }
    parts.push(match[1]);
    parts.push(
      <sub key={keyIdx++} className="text-[0.75em] leading-none">
        {match[2]}
      </sub>
    );
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < formula.length) {
    parts.push(formula.slice(lastIndex));
  }
  return parts.length > 0 ? parts : formula;
}

export const NistReferencePanel: React.FC<NistReferencePanelProps> = ({
  datasetCount,
  maxDatasets = 3,
  onLoadPrimary,
  onOverlaySpectrum,
}) => {
  const [query, setQuery] = useState('acetone');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<NistIrSearchResult[] | null>(null);
  const [loadingAction, setLoadingAction] = useState<{
    nistId: string;
    mode: 'load' | 'overlay';
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const atOverlayLimit = datasetCount >= maxDatasets;

  const runSearch = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setSearching(true);
    try {
      const items = await searchNistIr(clean);
      setResults(items);
      if (items.length === 0) {
        setErrorMsg(
          `No NIST Chemistry WebBook IR entries matched "${clean}". Try a simpler chemical name or CAS #.`
        );
      }
    } catch (err) {
      setResults(null);
      setErrorMsg(err instanceof Error ? err.message : 'NIST WebBook search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSearch(query);
  };

  const handleFetchAction = async (entry: NistIrSearchResult, mode: 'load' | 'overlay') => {
    if (mode === 'overlay' && atOverlayLimit) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setLoadingAction({ nistId: entry.nistId, mode });
    try {
      const spectrum = await fetchNistJcamp(entry.nistId, entry.indices[0] ?? 0);
      if (mode === 'load') {
        onLoadPrimary(entry, spectrum);
        setStatusMsg(
          `Loaded ${entry.name} (${spectrum.points.length} pts, ${
            spectrum.yMode === 'transmittance' ? '%T' : 'Abs'
          }).`
        );
      } else {
        onOverlaySpectrum(entry, spectrum);
        setStatusMsg(
          `Overlaid ${entry.name} (${spectrum.points.length} pts, ${
            spectrum.yMode === 'transmittance' ? '%T' : 'Abs'
          }).`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Could not download IR JCAMP-DX spectrum for NIST ${entry.nistId}.`
      );
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <SidebarSection
      title="NIST WebBook IR Search"
      action={
        <span className="font-mono text-[11px] text-[#5A6070]">
          {datasetCount}/{maxDatasets} active
        </span>
      }
    >
      <div className="space-y-2.5" data-testid="nist-reference-panel">
        <form onSubmit={handleSubmit} className="space-y-2">
          <div>
            <label className="block">
              <span className="block text-[11px] text-[#5A6070] mb-1">
                Chemical Name or CAS #
              </span>
              <input
                type="text"
                aria-label="NIST Chemical Name or CAS"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. acetone, ethanol, 67-64-1"
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#1D4ED8]"
              />
            </label>

            {/* Quick Search Chips */}
            <div
              className="flex flex-wrap gap-1 mt-1.5"
              role="group"
              aria-label="Quick NIST IR searches"
            >
              {QUICK_NIST_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={searching}
                  onClick={() => {
                    setQuery(chip);
                    void runSearch(chip);
                  }}
                  className="px-2 py-0.5 text-[10px] font-medium bg-[#F7F7F5] hover:bg-[#EEF2FF] text-[#334155] hover:text-[#1D4ED8] border border-[#E2E4E9] hover:border-[#1D4ED8]/40 rounded transition-colors disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded transition-colors disabled:opacity-50"
          >
            {searching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Searching NIST...</span>
              </>
            ) : (
              <>
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Search NIST</span>
              </>
            )}
          </button>
        </form>

        {errorMsg && (
          <div
            role="alert"
            className="px-2.5 py-2 text-[11px] leading-snug text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded"
          >
            {errorMsg}
          </div>
        )}

        {statusMsg && !errorMsg && (
          <div className="px-2.5 py-1.5 text-[11px] text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded">
            {statusMsg}
          </div>
        )}

        {/* Compact Scrollable Results List */}
        {results && results.length > 0 && (
          <div
            className="border border-[#E2E4E9] rounded bg-[#FCFCFB] overflow-hidden"
            data-testid="nist-search-results"
          >
            <div className="flex items-center justify-between px-2.5 py-1 bg-[#F7F7F5] border-b border-[#E2E4E9] text-[10px] text-[#5A6070]">
              <span>NIST IR Matches</span>
              <span className="font-mono">{results.length} found</span>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-[#E2E4E9]">
              {results.map((entry) => {
                const isLoadingLoad =
                  loadingAction?.nistId === entry.nistId && loadingAction.mode === 'load';
                const isLoadingOverlay =
                  loadingAction?.nistId === entry.nistId && loadingAction.mode === 'overlay';
                const anyLoading = loadingAction !== null;

                return (
                  <div
                    key={entry.nistId}
                    className="px-2.5 py-2 space-y-1.5 hover:bg-[#F7F7F5] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#111318] leading-tight truncate">
                        {entry.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-[#5A6070]">
                        {entry.formula && (
                          <span className="font-medium text-[#334155]">
                            {renderFormulaWithSubscripts(entry.formula)}
                          </span>
                        )}
                        {entry.cas && <span className="font-mono">CAS {entry.cas}</span>}
                        <span className="px-1.5 py-0.25 font-mono text-[10px] bg-white border border-[#E2E4E9] rounded text-[#475569]">
                          NIST {entry.nistId}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={anyLoading || atOverlayLimit}
                        onClick={() => void handleFetchAction(entry, 'overlay')}
                        title={
                          atOverlayLimit
                            ? 'Maximum of 3 spectra active. Remove a comparison spectrum first.'
                            : `Add ${entry.name} to FTIR comparison overlay`
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-[#111318] bg-white hover:bg-[#F1F5F9] border border-[#E2E4E9] rounded transition-colors disabled:opacity-45"
                      >
                        {isLoadingOverlay ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Layers className="w-3 h-3 text-[#0F766E]" aria-hidden="true" />
                        )}
                        <span>Overlay</span>
                      </button>

                      <button
                        type="button"
                        disabled={anyLoading}
                        onClick={() => void handleFetchAction(entry, 'load')}
                        title={`Load ${entry.name} as the primary active FTIR spectrum`}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded transition-colors disabled:opacity-45"
                      >
                        {isLoadingLoad ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Upload className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>Load</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Fallback Link & Local JCAMP-DX Tip */}
        <div className="pt-0.5 space-y-1">
          <a
            href={buildNistWebBookSearchUrl(query)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-[#1D4ED8] hover:underline"
          >
            <span>Open NIST WebBook in new tab</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
          <p className="text-[10px] leading-snug text-[#5A6070]">
            Local JCAMP-DX (<code className="font-mono">.jdx</code> /{' '}
            <code className="font-mono">.dx</code>) files can be dropped into either uploader above.
          </p>
        </div>
      </div>
    </SidebarSection>
  );
};
