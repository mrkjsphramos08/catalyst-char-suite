import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Filter,
  ListChecks,
  Loader2,
  RotateCcw,
  Search,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { sanitizeFilename } from '../utils/plotExport';
import {
  buildCodCifUrl,
  buildCodEntryUrl,
  buildCodSearchUrl,
  fetchCodCif,
  formatCodFormulaHill,
  getEffectiveRFactor,
  parseElementList,
  processCodResults,
  searchCod,
  type CodFetchError,
  type CodSearchEntry,
  type CodSortBy,
} from '../services/cod';
import {
  projectSticksToWavelength,
  simulatePowderXrdFromCif,
  type SimulatedStickPeak,
} from '../math/cifXrd';
import type { PhaseMatchScore } from '../math/xrd';
import {
  PHASE_SYMBOLS,
  pickDefaultPhaseSymbol,
  type PhaseSymbol,
} from '../utils/xrdFigureStyle';
import { SidebarSection } from './ControlPrimitives';

const QUICK_SEARCH_CHIPS = ['Li, Co, O', 'Co, O', 'Ni, O', 'Ti, O'] as const;

export interface LoadedReferencePhase {
  id: string;
  formula: string;
  name: string;
  spaceGroup: string;
  codId?: string;
  sourceLabel: string;
  color: string;
  symbol?: PhaseSymbol;
  visible: boolean;
  scale: number; // 0.2 to 1.0
  latticeShiftPct?: number; // -2.0 to +2.0 % (Δd/d Vegard solid-solution shift)
  peaks: SimulatedStickPeak[];
  expandedAtomCount: number;
}

export const REFERENCE_PHASE_COLORS = ['#0F766E', '#B45309', '#6D28D9'];

interface CodReferencePanelProps {
  loadedPhases: LoadedReferencePhase[];
  phaseMatchScores?: Record<string, PhaseMatchScore>;
  activeLambda: number;
  activeRadLabel: string;
  onAddPhase: (phase: Omit<LoadedReferencePhase, 'color'>) => void;
  onTogglePhaseVisible: (id: string) => void;
  onUpdatePhaseScale: (id: string, scale: number) => void;
  onUpdatePhaseShift?: (id: string, shiftPct: number) => void;
  onUpdatePhaseSymbol?: (id: string, symbol: PhaseSymbol) => void;
  onRemovePhase: (id: string) => void;
  onIndexWhWithPhase?: (id: string) => { matched: number; total: number };
}

function renderFormulaWithSubscripts(formula: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /([A-Za-z)\]])([0-9]+(?:\.[0-9]+)?)/g;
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

function formatCellMetadata(entry: CodSearchEntry): string[] {
  const segments: string[] = [];
  if (entry.a !== undefined && entry.c !== undefined) {
    segments.push(`a=${entry.a.toFixed(2)} c=${entry.c.toFixed(2)} Å`);
  } else if (entry.a !== undefined) {
    segments.push(`a=${entry.a.toFixed(2)} Å`);
  }
  if (entry.vol !== undefined) {
    segments.push(`V=${entry.vol >= 100 ? entry.vol.toFixed(1) : entry.vol.toFixed(2)} Å³`);
  }
  if (entry.year !== undefined) {
    segments.push(String(Math.round(entry.year)));
  }
  return segments;
}

function downloadStickCsv(
  phase: LoadedReferencePhase,
  activeLambda: number,
  activeRadLabel: string
) {
  const projected = projectSticksToWavelength(phase.peaks, activeLambda, 5, 165);
  const lines: string[] = [
    '# PhaseLab Reference XRD Stick List',
    `# Formula: ${phase.formula}`,
    `# Name: ${phase.name}`,
    `# Space Group: ${phase.spaceGroup}`,
    ...(phase.codId ? [`# COD ID: ${phase.codId}`] : []),
    `# Source: ${phase.sourceLabel}`,
    `# Active Wavelength: ${activeRadLabel} (${activeLambda.toFixed(5)} A)`,
    'hkl,two_theta_deg,d_spacing_A,rel_intensity_pct',
    ...projected.map(
      (p) => `"${p.hkl}",${p.twoTheta.toFixed(4)},${p.d.toFixed(5)},${p.intensity.toFixed(2)}`
    ),
  ];

  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = sanitizeFilename(phase.codId ? `cod_${phase.codId}` : phase.formula) || 'phase';
  link.href = url;
  link.download = `phaselab_sticks_${slug}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export const CodReferencePanel: React.FC<CodReferencePanelProps> = ({
  loadedPhases,
  phaseMatchScores = {},
  activeLambda,
  activeRadLabel,
  onAddPhase,
  onTogglePhaseVisible,
  onUpdatePhaseScale,
  onUpdatePhaseShift,
  onUpdatePhaseSymbol,
  onRemovePhase,
  onIndexWhWithPhase,
}) => {
  const [elements, setElements] = useState('Co, O');
  const [exactElements, setExactElements] = useState(true);
  const [formulaQuery, setFormulaQuery] = useState('');
  const [sgQuery, setSgQuery] = useState('');
  const [mineralText, setMineralText] = useState('');
  const [codIdQuery, setCodIdQuery] = useState('');

  const [uniquePolymorphs, setUniquePolymorphs] = useState(true);
  const [sortBy, setSortBy] = useState<CodSortBy>('quality');
  const [filterText, setFilterText] = useState('');

  const [showProxySettings, setShowProxySettings] = useState(false);
  const [proxyPrefix, setProxyPrefix] = useState('');

  const [searching, setSearching] = useState(false);
  const [refreshingRepeat, setRefreshingRepeat] = useState(false);
  const [searchStatusText, setSearchStatusText] = useState<string | null>(null);
  const [loadingCodId, setLoadingCodId] = useState<string | null>(null);
  const [rawResults, setRawResults] = useState<CodSearchEntry[] | null>(null);
  const [indexedFeedback, setIndexedFeedback] = useState<Record<string, string>>({});
  const [errorState, setErrorState] = useState<{
    message: string;
    directUrl?: string;
    codId?: string;
    retryAction?: () => void;
  } | null>(null);

  const [isDraggingCif, setIsDraggingCif] = useState(false);
  const cifInputRef = useRef<HTMLInputElement | null>(null);
  const lastQueryKeyRef = useRef<string | null>(null);

  const atLimit = loadedPhases.length >= 3;
  const loadedCodIdSet = useMemo(
    () => new Set(loadedPhases.map((p) => p.codId).filter((v): v is string => Boolean(v))),
    [loadedPhases]
  );

  const formattedFormulaPreview = useMemo(() => {
    const trimmed = formulaQuery.trim();
    if (!trimmed) return '';
    const hill = formatCodFormulaHill(trimmed);
    return hill && hill !== trimmed ? hill : '';
  }, [formulaQuery]);

  const displayedResults = useMemo(() => {
    if (!rawResults) return [];
    return processCodResults(rawResults, {
      uniquePolymorphs,
      sortBy,
      filterText,
    });
  }, [rawResults, uniquePolymorphs, sortBy, filterText]);

  const runSearch = async (
    query: {
      elements: string;
      exactElements: boolean;
      formula: string;
      sg: string;
      text: string;
      codId: string;
    },
    options?: { forceRefresh?: boolean }
  ) => {
    const queryKey = JSON.stringify({ ...query, proxyPrefix });
    const isRepeat = Boolean(
      options?.forceRefresh || (lastQueryKeyRef.current === queryKey && rawResults !== null)
    );

    setErrorState(null);
    setSearching(true);
    setRefreshingRepeat(isRepeat);
    const minPulse = isRepeat
      ? new Promise<void>((resolve) => setTimeout(resolve, 160))
      : Promise.resolve();

    try {
      const [entries] = await Promise.all([
        searchCod({
          elements: query.elements,
          exactElements: query.exactElements,
          formula: query.formula,
          sg: query.sg,
          text: query.text,
          codId: query.codId,
          limit: 50,
          proxyPrefix,
          bypassCache: isRepeat,
        }),
        minPulse,
      ]);
      lastQueryKeyRef.current = queryKey;
      setRawResults(entries);
      setFilterText('');
      if (entries.length === 0) {
        setSearchStatusText(null);
        setErrorState({
          message:
            'No matching COD entries found. Try broadening elements, formula, or space group.',
        });
      } else {
        const elCount = parseElementList(query.elements).length;
        const scopeWord =
          query.exactElements && elCount === 2
            ? 'binary phases'
            : query.exactElements && elCount === 3
            ? 'ternary phases'
            : entries.length === 1
            ? 'phase'
            : 'phases';
        const shownCount = processCodResults(entries, {
          uniquePolymorphs,
          sortBy,
          filterText: '',
        }).length;
        setSearchStatusText(
          `${isRepeat ? 'Updated' : 'Loaded'} · ${shownCount} ${scopeWord}`
        );
      }
    } catch (err) {
      await minPulse;
      // If a repeat refresh fails while offline but we already have cached entries for the exact same query, keep them visible and note cache fallback
      if (isRepeat && lastQueryKeyRef.current === queryKey && rawResults && rawResults.length > 0) {
        setSearchStatusText(`Refreshed from cache · ${displayedResults.length} phases`);
      } else {
        const codErr = err as CodFetchError;
        const fallbackUrl =
          codErr.directUrl ??
          (query.codId.trim()
            ? buildCodCifUrl(query.codId)
            : buildCodSearchUrl({
                elements: query.elements,
                exactElements: query.exactElements,
                formula: query.formula,
                sg: query.sg,
                text: query.text,
                codId: query.codId,
              }));
        setErrorState({
          message: codErr.message || 'COD search failed.',
          directUrl: codErr.isCorsOrNetwork || codErr.directUrl ? fallbackUrl : undefined,
          codId: query.codId.trim() || undefined,
          retryAction: () => {
            void runSearch(query, { forceRefresh: true });
          },
        });
      }
    } finally {
      setSearching(false);
      setRefreshingRepeat(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runSearch({
      elements,
      exactElements,
      formula: formulaQuery,
      sg: sgQuery,
      text: mineralText,
      codId: codIdQuery,
    });
  };

  const handleQuickChip = (chipElements: string) => {
    setElements(chipElements);
    setExactElements(true);
    setFormulaQuery('');
    setSgQuery('');
    setMineralText('');
    setCodIdQuery('');
    void runSearch({
      elements: chipElements,
      exactElements: true,
      formula: '',
      sg: '',
      text: '',
      codId: '',
    });
  };

  const handleLoadCodEntry = async (entry: CodSearchEntry) => {
    if (loadedCodIdSet.has(entry.codId)) return;
    if (atLimit) {
      setErrorState({
        message:
          'Maximum of 3 COD/CIF reference stick overlays reached. Remove one to add another.',
      });
      return;
    }
    setErrorState(null);
    setLoadingCodId(entry.codId);
    try {
      const cifText = await fetchCodCif(entry.codId, proxyPrefix);
      const sim = simulatePowderXrdFromCif(cifText, {
        lambdaAngstrom: 1.5406,
        twoThetaMin: 10,
        twoThetaMax: 80,
      });
      if (sim.peaks.length === 0) {
        throw new Error(
          `No reflections found between 10° and 80° (Cu Kα) for COD ${entry.codId}.`
        );
      }
      onAddPhase({
        id: `cod-${entry.codId}-${Date.now()}`,
        formula: entry.formula !== 'Unknown' ? entry.formula : sim.parsed.formula,
        name: entry.mineral || entry.commonname || entry.chemname || sim.parsed.name,
        spaceGroup: entry.sg !== '—' ? entry.sg : sim.parsed.spaceGroup,
        codId: entry.codId,
        sourceLabel: `COD ${entry.codId}`,
        visible: true,
        scale: 0.9,
        peaks: sim.peaks,
        expandedAtomCount: sim.parsed.expandedSites.length,
      });
    } catch (err) {
      const codErr = err as CodFetchError;
      setErrorState({
        message: codErr.message || `Failed to load COD ${entry.codId}.`,
        directUrl: buildCodCifUrl(entry.codId),
        codId: entry.codId,
        retryAction: () => {
          void handleLoadCodEntry(entry);
        },
      });
    } finally {
      setLoadingCodId(null);
    }
  };

  const handleIndexWhClick = (phaseId: string) => {
    if (!onIndexWhWithPhase) return;
    const result = onIndexWhWithPhase(phaseId);
    const label =
      result.total > 0 ? `Indexed ${result.matched}/${result.total}` : 'No W-H peaks';
    setIndexedFeedback((prev) => ({ ...prev, [phaseId]: label }));
    setTimeout(() => {
      setIndexedFeedback((prev) => {
        if (!(phaseId in prev)) return prev;
        const next = { ...prev };
        delete next[phaseId];
        return next;
      });
    }, 2400);
  };

  const processLocalCif = (file: File) => {
    if (atLimit) {
      setErrorState({
        message:
          'Maximum of 3 COD/CIF reference stick overlays reached. Remove one to load another.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const sim = simulatePowderXrdFromCif(text, {
          lambdaAngstrom: 1.5406,
          twoThetaMin: 10,
          twoThetaMax: 80,
        });
        if (sim.peaks.length === 0) {
          throw new Error(
            'CIF parsed successfully, but no allowed reflections fell within 10°–80°.'
          );
        }
        setErrorState(null);
        const baseName = file.name.replace(/\.cif$/i, '');
        onAddPhase({
          id: `cif-${Date.now()}`,
          formula:
            sim.parsed.formula !== 'Unknown Phase' ? sim.parsed.formula : baseName,
          name: sim.parsed.name !== 'Unknown Phase' ? sim.parsed.name : baseName,
          spaceGroup: sim.parsed.spaceGroup,
          codId: sim.parsed.codId,
          sourceLabel: file.name,
          visible: true,
          scale: 0.9,
          peaks: sim.peaks,
          expandedAtomCount: sim.parsed.expandedSites.length,
        });
      } catch (err) {
        setErrorState({
          message: `${file.name}: ${(err as Error).message || 'Could not parse CIF file.'}`,
        });
      }
    };
    reader.onerror = () => {
      setErrorState({ message: `Could not read "${file.name}".` });
    };
    reader.readAsText(file);
  };

  return (
    <SidebarSection
      title="COD Reference Search"
      action={
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            {loadedPhases.length}/3 loaded
          </span>
          <button
            type="button"
            onClick={() => setShowProxySettings((v) => !v)}
            aria-expanded={showProxySettings}
            aria-label="Connection / Proxy Settings"
            title="Connection / Proxy Settings"
            className={`p-1 rounded border transition-colors ${
              showProxySettings || proxyPrefix.trim()
                ? 'text-[#141413] bg-white border-[#D4D4CE] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                : 'text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC] border-transparent'
            }`}
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      }
    >
      {showProxySettings && (
        <div className="p-2 bg-white border border-[#E4E4E0] rounded space-y-1">
          <label className="block">
            <span className="block text-[10px] font-medium text-[#575753] mb-0.5">
              Optional CORS Proxy Override (blank = built-in /api/cod)
            </span>
            <input
              type="url"
              aria-label="CORS Proxy Prefix"
              value={proxyPrefix}
              onChange={(e) => setProxyPrefix(e.target.value)}
              placeholder="https://corsproxy.io/?"
              className="w-full h-7 px-2 text-[11px] font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
          </label>
        </div>
      )}

      <form onSubmit={handleSearch} className="space-y-2">
        <div className="space-y-1.5">
          <label className="block">
            <span className="block text-[11px] text-[#575753] mb-0.5">
              Elements (comma-separated)
            </span>
            <input
              type="text"
              aria-label="COD Elements"
              value={elements}
              onChange={(e) => setElements(e.target.value)}
              placeholder="e.g. Co, O or Li, Co, O"
              className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
          </label>

          {/* 4 One-Click Quick Search Chips */}
          <div
            className="grid grid-cols-4 gap-1"
            role="group"
            aria-label="Quick element searches"
          >
            {QUICK_SEARCH_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={searching}
                onClick={() => handleQuickChip(chip)}
                className="h-6 px-1 text-[10px] font-mono text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors whitespace-nowrap truncate"
                title={`Quick search COD for exact elements: ${chip}`}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
          <span>Exact elements only</span>
          <input
            type="checkbox"
            checked={exactElements}
            onChange={(e) => setExactElements(e.target.checked)}
            className="w-3.5 h-3.5"
          />
        </label>

        {/* Chemical Formula & Space Group */}
        <div className="grid grid-cols-12 gap-1.5">
          <label className="col-span-6 block">
            <span className="block text-[11px] text-[#575753] mb-0.5">
              Chemical Formula
            </span>
            <input
              type="text"
              aria-label="COD Chemical Formula"
              value={formulaQuery}
              onChange={(e) => setFormulaQuery(e.target.value)}
              placeholder="e.g. LiCoO2"
              className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
            {formattedFormulaPreview && (
              <span className="block text-[10px] font-mono text-[#575753] mt-0.5 truncate">
                Hill: {formattedFormulaPreview}
              </span>
            )}
          </label>
          <label className="col-span-6 block">
            <span className="block text-[11px] text-[#575753] mb-0.5">Space Group</span>
            <input
              type="text"
              aria-label="COD Space Group"
              value={sgQuery}
              onChange={(e) => setSgQuery(e.target.value)}
              placeholder="e.g. R -3 m"
              className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
          </label>
        </div>

        {/* Mineral / Name & COD ID */}
        <div className="grid grid-cols-12 gap-1.5">
          <label className="col-span-7 block">
            <span className="block text-[11px] text-[#575753] mb-0.5">Mineral / Name</span>
            <input
              type="text"
              aria-label="COD Mineral or Chemical Name"
              value={mineralText}
              onChange={(e) => setMineralText(e.target.value)}
              placeholder="Optional"
              className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
          </label>
          <label className="col-span-5 block">
            <span className="block text-[11px] text-[#575753] mb-0.5">COD ID</span>
            <input
              type="text"
              aria-label="COD ID"
              value={codIdQuery}
              onChange={(e) => setCodIdQuery(e.target.value)}
              placeholder="e.g. 1010093"
              className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={searching}
          data-testid="cod-search-submit"
          className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-45 rounded transition-colors whitespace-nowrap"
        >
          {searching ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {searching
              ? refreshingRepeat
                ? 'Refreshing COD…'
                : 'Searching COD…'
              : 'Search COD'}
          </span>
        </button>
        {searchStatusText && !searching && (
          <div
            role="status"
            data-testid="cod-search-status"
            className="text-[10.5px] font-mono text-[var(--ink-muted)] text-right tabular-nums"
          >
            {searchStatusText}
          </div>
        )}
      </form>

      {/* Inline Error / Timeout Retry / CORS Fallback Banner */}
      {errorState && (
        <div
          role="alert"
          className="p-2.5 text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded space-y-2"
        >
          <p className="leading-snug">{errorState.message}</p>
          {errorState.retryAction && (
            <button
              type="button"
              disabled={searching || loadingCodId !== null}
              onClick={errorState.retryAction}
              data-testid="cod-retry-btn"
              className="inline-flex items-center gap-1.5 h-6 px-2.5 text-[11px] font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors disabled:opacity-45"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
          {errorState.directUrl && (
            <p className="text-[11px] leading-snug text-[#7F1D1D]">
              Direct browser access to COD may be blocked by CORS.{' '}
              <a
                href={errorState.directUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium inline-flex items-center gap-0.5 text-[#141413]"
              >
                <span>
                  {errorState.codId
                    ? `Download COD ${errorState.codId}.cif`
                    : 'Open COD query in new tab'}
                </span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>{' '}
              and drag-and-drop the `.cif` file below.
            </p>
          )}
        </div>
      )}

      {/* Deduplication, Sort, Filter & Rich Search Results */}
      {rawResults && rawResults.length > 0 && (
        <div className="space-y-1.5" data-testid="cod-results-section">
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#141413] cursor-pointer">
              <input
                type="checkbox"
                checked={uniquePolymorphs}
                onChange={(e) => setUniquePolymorphs(e.target.checked)}
                className="w-3.5 h-3.5"
              />
              <span>Unique Polymorphs Only</span>
            </label>
            <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
              {displayedResults.length}/{rawResults.length}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5">
              <span className="text-[11px] text-[#575753] shrink-0">Sort</span>
              <select
                aria-label="Sort COD results"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as CodSortBy)}
                className="flex-1 min-w-0 h-7 px-2 text-[11px] bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
              >
                <option value="quality">Best Quality (R-factor)</option>
                <option value="year">Newest Year</option>
                <option value="volume">Smallest Cell Volume</option>
              </select>
            </label>
            <div className="relative">
              <Filter
                className="w-3 h-3 text-[var(--ink-muted)] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Filter COD results"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by space group, mineral, or COD ID..."
                className="w-full h-7 pl-6 pr-2 text-[11px] bg-white border border-[#D4D4CE] rounded text-[#141413] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[#18181B]"
              />
            </div>
          </div>

          {displayedResults.length === 0 ? (
            <div className="px-2.5 py-3 text-center text-[11px] text-[#575753] border border-[#E4E4E0] rounded bg-white">
              No results match &ldquo;{filterText}&rdquo;.
            </div>
          ) : (
            <div
              className="border border-[#E4E4E0] rounded divide-y divide-[#E4E4E0] max-h-60 overflow-y-auto bg-white"
              data-testid="cod-results-list"
            >
              {displayedResults.map((entry) => {
                const isLoading = loadingCodId === entry.codId;
                const isLoaded = loadedCodIdSet.has(entry.codId);
                const rVal = getEffectiveRFactor(entry);
                const readableName = entry.mineral || entry.commonname || entry.chemname;
                const metaParts = formatCellMetadata(entry);
                const rDotColor =
                  rVal !== undefined
                    ? rVal <= 0.05
                      ? '#0F766E'
                      : rVal <= 0.1
                      ? '#B45309'
                      : '#8A8A84'
                    : '';

                return (
                  <div
                    key={entry.codId}
                    className="px-2.5 py-2 space-y-1 text-xs hover:bg-[#FAFAF9]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-semibold text-[#141413]">
                            {renderFormulaWithSubscripts(entry.formula)}
                          </span>
                          <span className="text-[10px] font-mono text-[#575753]">
                            {entry.sg}
                          </span>
                        </div>
                        {readableName && (
                          <p
                            className="text-[11px] text-[#575753] truncate mt-0.5"
                            title={readableName}
                          >
                            {readableName}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isLoading || isLoaded || atLimit}
                        onClick={() => handleLoadCodEntry(entry)}
                        aria-label={
                          isLoaded
                            ? `COD ${entry.codId} loaded`
                            : `Load sticks for COD ${entry.codId}`
                        }
                        className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded shrink-0 whitespace-nowrap border transition-colors ${
                          isLoaded
                            ? 'text-[#575753] bg-[#F7F7F5] border-[#E4E4E0] cursor-default'
                            : 'text-[#141413] bg-white border-[#D4D4CE] hover:bg-[#18181B] hover:text-white hover:border-[#18181B] disabled:opacity-45'
                        }`}
                      >
                        {isLoading ? (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            <span>Loading…</span>
                          </>
                        ) : isLoaded ? (
                          <>
                            <Check className="w-3 h-3" aria-hidden="true" />
                            <span>Loaded</span>
                          </>
                        ) : (
                          <span>Load Sticks</span>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-1.5 flex-wrap font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                      <div className="flex items-center gap-1 flex-wrap min-w-0">
                        <a
                          href={buildCodEntryUrl(entry.codId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#575753] hover:text-[#141413] underline decoration-[#D4D4CE] shrink-0"
                        >
                          <span>COD {entry.codId}</span>
                          <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                        </a>
                        {metaParts.map((seg, i) => (
                          <React.Fragment key={i}>
                            <span aria-hidden="true">·</span>
                            <span>{seg}</span>
                          </React.Fragment>
                        ))}
                      </div>
                      {rVal !== undefined && (
                        <span
                          title={
                            entry.rObs !== undefined
                              ? `Observed R-factor (Robs = ${entry.rObs})`
                              : `All-reflection R-factor (Rall = ${entry.rAll})`
                          }
                          className="inline-flex items-center gap-1 text-[10px] font-mono text-[#575753] shrink-0"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{ backgroundColor: rDotColor }}
                            aria-hidden="true"
                          />
                          <span>R={rVal.toFixed(3)}</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Direct Local .cif Dropzone & Button */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingCif(true);
        }}
        onDragLeave={() => setIsDraggingCif(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingCif(false);
          const file = e.dataTransfer.files?.[0];
          if (file) processLocalCif(file);
        }}
        className={`border rounded px-2.5 py-2 transition-colors ${
          isDraggingCif
            ? 'border-[#18181B] bg-[#EFEFEC]'
            : 'border-[#D4D4CE] bg-white hover:border-[#8A8A84]'
        }`}
      >
        <input
          ref={cifInputRef}
          type="file"
          accept=".cif,chemical/x-cif,text/plain"
          aria-label="Load Local CIF file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) processLocalCif(file);
            if (cifInputRef.current) cifInputRef.current.value = '';
          }}
          className="sr-only"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#141413]">Load Local .cif</p>
            <p className="text-[10px] font-mono text-[var(--ink-muted)]">Drop CIF 1.1 or browse</p>
          </div>
          <button
            type="button"
            disabled={atLimit}
            onClick={() => cifInputRef.current?.click()}
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[#141413] bg-white border border-[#D4D4CE] rounded hover:bg-[#EFEFEC] disabled:opacity-45 shrink-0 whitespace-nowrap"
          >
            <Upload className="w-3 h-3 text-[#575753]" aria-hidden="true" />
            <span>Load .cif</span>
          </button>
        </div>
      </div>

      {/* Loaded COD / CIF Reference Overlays */}
      {loadedPhases.length > 0 && (
        <div className="space-y-2 pt-1" data-testid="loaded-cif-phases">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#575753]">
            Active Stick Overlays ({loadedPhases.length}/3)
          </div>
          {loadedPhases.map((phase, phaseIdx) => {
            const phaseSymbol = phase.symbol ?? pickDefaultPhaseSymbol(phaseIdx);
            const match = phaseMatchScores[phase.id];
            const matchDotColor =
              match && match.total > 0
                ? match.fomPct >= 70
                  ? '#0F766E'
                  : match.fomPct >= 40
                  ? '#B45309'
                  : '#8A8A84'
                : '#8A8A84';

            const feedbackMsg = indexedFeedback[phase.id];

            return (
              <div
                key={phase.id}
                className="p-2.5 bg-white border border-[#E4E4E0] rounded space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {onUpdatePhaseSymbol ? (
                      <button
                        type="button"
                        data-testid={`phase-symbol-btn-${phase.id}`}
                        onClick={() => {
                          const curIdx = PHASE_SYMBOLS.indexOf(phaseSymbol);
                          const nextSym = PHASE_SYMBOLS[(curIdx + 1) % PHASE_SYMBOLS.length];
                          onUpdatePhaseSymbol(phase.id, nextSym);
                        }}
                        title={`Phase marker symbol: ${phaseSymbol} (click to cycle ● ▲ ■ ◆ ★ ▼)`}
                        aria-label={`Cycle phase symbol for ${phase.formula} (currently ${phaseSymbol})`}
                        className="w-6 h-6 inline-flex items-center justify-center rounded border border-[#E4E4E0] bg-[#FAFAF8] hover:border-[#141413] text-xs leading-none shrink-0"
                        style={{ color: phase.color }}
                      >
                        {phaseSymbol}
                      </button>
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-xs mt-1 shrink-0"
                        style={{ backgroundColor: phase.color }}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-semibold text-[#141413]">
                          {renderFormulaWithSubscripts(phase.formula)}
                        </span>
                        {match && match.total > 0 && (
                          <span
                            data-testid={`phase-match-score-${phase.id}`}
                            title={`DIFFRAC.EVA intensity-weighted FOM = ${match.fomPct}% (${match.matched}/${match.total} reference sticks with I ≥ 10% matched within ±0.25°)`}
                            className="inline-flex items-center gap-1 text-[10px] font-mono font-medium text-[#141413] tabular-nums"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: matchDotColor }}
                              aria-hidden="true"
                            />
                            <span>FOM {match.fomPct}%</span>
                            <span className="text-[var(--ink-muted)]">
                              ({match.matched}/{match.total})
                            </span>
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                          {phase.spaceGroup}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-[var(--ink-muted)] flex items-center gap-1.5 flex-wrap">
                        <span>{phase.peaks.length} sticks</span>
                        <span>·</span>
                        {phase.codId ? (
                          <a
                            href={buildCodEntryUrl(phase.codId)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#575753] hover:text-[#141413] underline decoration-[#D4D4CE] inline-flex items-center gap-0.5"
                          >
                            <span>COD {phase.codId}</span>
                            <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="truncate max-w-[130px]" title={phase.sourceLabel}>
                            {phase.sourceLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePhaseVisible(phase.id)}
                      aria-label={`${phase.visible ? 'Hide' : 'Show'} ${phase.formula} reference sticks`}
                      title={phase.visible ? 'Hide sticks' : 'Show sticks'}
                      className="p-1 text-[#575753] hover:text-[#141413] rounded"
                    >
                      {phase.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemovePhase(phase.id)}
                      aria-label={`Remove ${phase.formula} reference phase`}
                      title="Remove phase"
                      className="p-1 text-[#575753] hover:text-[#C81E1E] rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="text-[10px] text-[#575753] shrink-0 w-9">Scale</label>
                  <input
                    type="range"
                    aria-label={`${phase.formula} stick scale height`}
                    min={0.2}
                    max={1.0}
                    step={0.05}
                    value={phase.scale}
                    onChange={(e) => onUpdatePhaseScale(phase.id, Number(e.target.value))}
                    className="flex-1"
                  />
                  <span className="font-mono text-[10px] text-[#575753] w-11 text-right tabular-nums">
                    {Math.round(phase.scale * 100)}%
                  </span>
                </div>

                {onUpdatePhaseShift && (
                  <div className="flex items-center gap-1.5">
                    <label
                      className="text-[10px] text-[#575753] shrink-0 w-9"
                      title="Vegard solid-solution lattice expansion/contraction (Δd/d %)"
                    >
                      Δd/d
                    </label>
                    <input
                      type="range"
                      aria-label={`${phase.formula} lattice shift percent`}
                      data-testid={`phase-lattice-shift-${phase.id}`}
                      min={-2.0}
                      max={2.0}
                      step={0.05}
                      value={phase.latticeShiftPct ?? 0}
                      onChange={(e) => onUpdatePhaseShift(phase.id, Number(e.target.value))}
                      className="flex-1"
                    />
                    <span className="font-mono text-[10px] text-[#575753] w-11 text-right tabular-nums">
                      {(phase.latticeShiftPct ?? 0) >= 0 ? '+' : ''}
                      {(phase.latticeShiftPct ?? 0).toFixed(2)}%
                    </span>
                    {Math.abs(phase.latticeShiftPct ?? 0) > 1e-6 && (
                      <button
                        type="button"
                        onClick={() => onUpdatePhaseShift(phase.id, 0)}
                        title="Reset lattice shift to 0%"
                        aria-label={`Reset ${phase.formula} lattice shift to 0%`}
                        className="h-6 min-w-[24px] px-1.5 text-[10px] font-mono text-[#575753] hover:text-[#141413] border border-[#D4D4CE] rounded bg-[#F7F7F5]"
                      >
                        0%
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleIndexWhClick(phase.id)}
                    title="Re-index Williamson-Hall & Lattice Refinement (hkl) values using this phase's reflections within ±0.30°"
                    className="inline-flex items-center justify-center gap-1 h-6 px-2 text-[11px] font-medium text-[#141413] bg-[#F7F7F5] border border-[#D4D4CE] hover:bg-[#18181B] hover:text-white hover:border-[#18181B] rounded transition-colors whitespace-nowrap"
                  >
                    <ListChecks className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{feedbackMsg || 'Index W-H'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadStickCsv(phase, activeLambda, activeRadLabel)}
                    title="Export simulated stick list as CSV"
                    className="inline-flex items-center justify-center gap-1 h-6 px-2 text-[11px] font-medium text-[#141413] bg-white border border-[#D4D4CE] hover:bg-[#EFEFEC] rounded transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SidebarSection>
  );
};
