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
        <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
          {datasetCount}/{maxDatasets} active
        </span>
      }
    >
      <div className="space-y-2.5" data-testid="nist-reference-panel">
        <form onSubmit={handleSubmit} className="space-y-2">
          <div>
            <label className="block">
              <span className="block text-[11px] text-[#575753] mb-1">
                Chemical Name or CAS #
              </span>
              <input
                type="text"
                aria-label="NIST Chemical Name or CAS"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g. acetone, ethanol, 67-64-1"
                className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#18181B]"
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
                  className="h-6 px-2 text-[10px] font-medium bg-white hover:bg-[#EFEFEC] text-[#141413] border border-[#D4D4CE] rounded transition-colors disabled:opacity-45"
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded transition-colors disabled:opacity-45"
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
          <div className="px-2.5 py-1.5 text-[11px] text-[#141413] bg-white border border-[#E4E4E0] rounded flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E] shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Compact Scrollable Results List */}
        {results && results.length > 0 && (
          <div
            className="border border-[#E4E4E0] rounded bg-white overflow-hidden"
            data-testid="nist-search-results"
          >
            <div className="flex items-center justify-between px-2.5 py-1 bg-[#FAFAF9] border-b border-[#E4E4E0] text-[10px] text-[#575753]">
              <span>NIST IR Matches</span>
              <span className="font-mono text-[var(--ink-muted)]">{results.length} found</span>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-[#E4E4E0]">
              {results.map((entry) => {
                const isLoadingLoad =
                  loadingAction?.nistId === entry.nistId && loadingAction.mode === 'load';
                const isLoadingOverlay =
                  loadingAction?.nistId === entry.nistId && loadingAction.mode === 'overlay';
                const anyLoading = loadingAction !== null;

                return (
                  <div
                    key={entry.nistId}
                    className="px-2.5 py-2 space-y-1.5 hover:bg-[#FAFAF9] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#141413] leading-tight truncate">
                        {entry.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10px] text-[var(--ink-muted)]">
                        {entry.formula && (
                          <span className="font-mono font-medium text-[#575753]">
                            {renderFormulaWithSubscripts(entry.formula)}
                          </span>
                        )}
                        {entry.cas && <span className="font-mono">CAS {entry.cas}</span>}
                        <span className="font-mono text-[10px] text-[#575753]">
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
                        className="flex-1 h-6 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors disabled:opacity-45"
                      >
                        {isLoadingOverlay ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <Layers className="w-3 h-3 text-[#575753]" aria-hidden="true" />
                        )}
                        <span>Overlay</span>
                      </button>

                      <button
                        type="button"
                        disabled={anyLoading}
                        onClick={() => void handleFetchAction(entry, 'load')}
                        title={`Load ${entry.name} as the primary active FTIR spectrum`}
                        className="flex-1 h-6 inline-flex items-center justify-center gap-1 px-2 text-[11px] font-medium text-white bg-[#18181B] hover:bg-[#27272A] border border-[#18181B] rounded transition-colors disabled:opacity-45"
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
            className="inline-flex items-center gap-1 text-[11px] text-[#575753] hover:text-[#141413] underline decoration-[#D4D4CE]"
          >
            <span>Open NIST WebBook in new tab</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
          <p className="text-[10px] leading-snug text-[var(--ink-muted)]">
            Local JCAMP-DX (<code className="font-mono">.jdx</code> /{' '}
            <code className="font-mono">.dx</code>) files can be dropped directly into the dataset header.
          </p>
        </div>
      </div>
    </SidebarSection>
  );
};
