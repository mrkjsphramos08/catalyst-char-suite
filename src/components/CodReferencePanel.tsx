import React, { useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Settings,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  buildCodCifUrl,
  buildCodEntryUrl,
  buildCodSearchUrl,
  fetchCodCif,
  searchCod,
  type CodFetchError,
  type CodSearchEntry,
} from '../services/cod';
import {
  projectSticksToWavelength,
  simulatePowderXrdFromCif,
  type SimulatedStickPeak,
} from '../math/cifXrd';
import type { PhaseMatchScore } from '../math/xrd';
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
  visible: boolean;
  scale: number; // 0.2 to 1.0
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
  onRemovePhase: (id: string) => void;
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
  const slug = (phase.codId ? `cod_${phase.codId}` : phase.formula)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_');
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
  onRemovePhase,
}) => {
  const [elements, setElements] = useState('Co, O');
  const [exactElements, setExactElements] = useState(true);
  const [mineralText, setMineralText] = useState('');
  const [codIdQuery, setCodIdQuery] = useState('');
  const [maxResults, setMaxResults] = useState(15);

  const [showProxySettings, setShowProxySettings] = useState(false);
  const [proxyPrefix, setProxyPrefix] = useState('');

  const [searching, setSearching] = useState(false);
  const [loadingCodId, setLoadingCodId] = useState<string | null>(null);
  const [results, setResults] = useState<CodSearchEntry[] | null>(null);
  const [errorState, setErrorState] = useState<{
    message: string;
    directUrl?: string;
    codId?: string;
  } | null>(null);

  const [isDraggingCif, setIsDraggingCif] = useState(false);
  const cifInputRef = useRef<HTMLInputElement | null>(null);

  const atLimit = loadedPhases.length >= 3;

  const runSearch = async (query: {
    elements: string;
    exactElements: boolean;
    text: string;
    codId: string;
  }) => {
    setErrorState(null);
    setSearching(true);
    try {
      const entries = await searchCod({
        elements: query.elements,
        exactElements: query.exactElements,
        text: query.text,
        codId: query.codId,
        limit: maxResults,
        proxyPrefix,
      });
      setResults(entries);
      if (entries.length === 0) {
        setErrorState({
          message:
            'No matching COD entries found. Try broadening elements or removing exact-element filter.',
        });
      }
    } catch (err) {
      const codErr = err as CodFetchError;
      const fallbackUrl =
        codErr.directUrl ??
        (query.codId.trim()
          ? buildCodCifUrl(query.codId)
          : buildCodSearchUrl({
              elements: query.elements,
              exactElements: query.exactElements,
              text: query.text,
              codId: query.codId,
            }));
      setErrorState({
        message: codErr.message || 'COD search failed.',
        directUrl: codErr.isCorsOrNetwork || codErr.directUrl ? fallbackUrl : undefined,
        codId: query.codId.trim() || undefined,
      });
    } finally {
      setSearching(false);
    }
  };

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await runSearch({
      elements,
      exactElements,
      text: mineralText,
      codId: codIdQuery,
    });
  };

  const handleQuickChip = (chipElements: string) => {
    setElements(chipElements);
    setExactElements(true);
    setMineralText('');
    setCodIdQuery('');
    void runSearch({
      elements: chipElements,
      exactElements: true,
      text: '',
      codId: '',
    });
  };

  const handleLoadCodEntry = async (entry: CodSearchEntry) => {
    if (atLimit) {
      setErrorState({
        message: 'Maximum of 3 COD/CIF reference stick overlays reached. Remove one to add another.',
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
        throw new Error(`No reflections found between 10° and 80° (Cu Kα) for COD ${entry.codId}.`);
      }
      onAddPhase({
        id: `cod-${entry.codId}-${Date.now()}`,
        formula: entry.formula !== 'Unknown' ? entry.formula : sim.parsed.formula,
        name: entry.mineral || entry.chemname || sim.parsed.name,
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
      });
    } finally {
      setLoadingCodId(null);
    }
  };

  const processLocalCif = (file: File) => {
    if (atLimit) {
      setErrorState({
        message: 'Maximum of 3 COD/CIF reference stick overlays reached. Remove one to load another.',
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
          throw new Error('CIF parsed successfully, but no allowed reflections fell within 10°–80°.');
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
          <span className="font-mono text-[11px] text-[#5A6070]">
            {loadedPhases.length}/3 loaded
          </span>
          <button
            type="button"
            onClick={() => setShowProxySettings((v) => !v)}
            aria-expanded={showProxySettings}
            aria-label="Connection / Proxy Settings"
            title="Connection / Proxy Settings"
            className={`p-1 rounded transition-colors ${
              showProxySettings || proxyPrefix.trim()
                ? 'text-[#1D4ED8] bg-[#1D4ED8]/10'
                : 'text-[#5A6070] hover:text-[#111318] hover:bg-[#F7F7F5]'
            }`}
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      }
    >
      {showProxySettings && (
        <div className="p-2 bg-[#F7F7F5] border border-[#E2E4E9] rounded space-y-1">
          <label className="block">
            <span className="block text-[10px] font-medium text-[#5A6070] mb-0.5">
              Optional CORS Proxy Override (blank = built-in /api/cod)
            </span>
            <input
              type="url"
              aria-label="CORS Proxy Prefix"
              value={proxyPrefix}
              onChange={(e) => setProxyPrefix(e.target.value)}
              placeholder="https://corsproxy.io/?"
              className="w-full px-2 py-1 text-[11px] font-mono bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            />
          </label>
        </div>
      )}

      <form onSubmit={handleSearch} className="space-y-2">
        <div className="space-y-1.5">
          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-0.5">
              Elements (comma-separated)
            </span>
            <input
              type="text"
              aria-label="COD Elements"
              value={elements}
              onChange={(e) => setElements(e.target.value)}
              placeholder="e.g. Co, O or Li, Co, O"
              className="w-full px-2 py-1 text-xs font-mono bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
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
                className="px-1.5 py-0.5 text-[10px] font-mono text-[#111318] bg-[#F7F7F5] hover:bg-[#1D4ED8]/10 hover:text-[#1D4ED8] hover:border-[#1D4ED8]/40 border border-[#E2E4E9] rounded transition-colors whitespace-nowrap truncate"
                title={`Quick search COD for exact elements: ${chip}`}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
          <span>Exact elements only (nel)</span>
          <input
            type="checkbox"
            checked={exactElements}
            onChange={(e) => setExactElements(e.target.checked)}
            className="accent-[#1D4ED8] w-3.5 h-3.5"
          />
        </label>

        <div className="grid grid-cols-12 gap-1.5">
          <label className="col-span-7 block">
            <span className="block text-[11px] text-[#5A6070] mb-0.5">Mineral / Name</span>
            <input
              type="text"
              aria-label="COD Mineral or Chemical Name"
              value={mineralText}
              onChange={(e) => setMineralText(e.target.value)}
              placeholder="Optional"
              className="w-full px-2 py-1 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            />
          </label>
          <label className="col-span-5 block">
            <span className="block text-[11px] text-[#5A6070] mb-0.5">COD ID</span>
            <input
              type="text"
              aria-label="COD ID"
              value={codIdQuery}
              onChange={(e) => setCodIdQuery(e.target.value)}
              placeholder="e.g. 1010093"
              className="w-full px-2 py-1 text-xs font-mono bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            />
          </label>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-[#5A6070] shrink-0">
            <span>Max</span>
            <input
              type="number"
              aria-label="Max COD results"
              min={1}
              max={50}
              value={maxResults}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 1) setMaxResults(Math.min(50, Math.round(v)));
              }}
              className="w-12 px-1.5 py-1 text-center font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
            />
          </label>

          <button
            type="submit"
            disabled={searching}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#94A3B8] rounded transition-colors whitespace-nowrap"
          >
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{searching ? 'Searching…' : 'Search COD'}</span>
          </button>
        </div>
      </form>

      {/* Inline Error / CORS Fallback Banner */}
      {errorState && (
        <div
          role="alert"
          className="p-2.5 text-xs bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded space-y-1.5"
        >
          <p className="leading-snug">{errorState.message}</p>
          {errorState.directUrl && (
            <p className="text-[11px] leading-snug text-[#7F1D1D]">
              Direct browser access to COD may be blocked by CORS.{' '}
              <a
                href={errorState.directUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-medium inline-flex items-center gap-0.5 text-[#1D4ED8]"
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

      {/* Search Results List */}
      {results && results.length > 0 && (
        <div
          className="border border-[#E2E4E9] rounded divide-y divide-[#E2E4E9] max-h-48 overflow-y-auto bg-[#FCFCFB]"
          data-testid="cod-results-list"
        >
          {results.map((entry) => {
            const isLoading = loadingCodId === entry.codId;
            return (
              <div
                key={entry.codId}
                className="px-2.5 py-2 flex items-start justify-between gap-2 text-xs hover:bg-[#F7F7F5]"
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-mono font-semibold text-[#111318]">
                      {entry.formula}
                    </span>
                    <span className="font-mono text-[10px] text-[#5A6070]">
                      {entry.sg}
                    </span>
                  </div>
                  {(entry.mineral || entry.chemname) && (
                    <p
                      className="text-[11px] text-[#5A6070] truncate"
                      title={entry.mineral || entry.chemname}
                    >
                      {entry.mineral || entry.chemname}
                    </p>
                  )}
                  <a
                    href={buildCodEntryUrl(entry.codId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-mono text-[10px] text-[#1D4ED8] hover:underline"
                  >
                    <span>COD {entry.codId}</span>
                    <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                  </a>
                </div>

                <button
                  type="button"
                  disabled={isLoading || atLimit}
                  onClick={() => handleLoadCodEntry(entry)}
                  className="px-2 py-1 text-[11px] font-medium text-[#111318] bg-white border border-[#E2E4E9] hover:border-[#1D4ED8] hover:text-[#1D4ED8] disabled:opacity-50 rounded shrink-0 whitespace-nowrap"
                >
                  {isLoading ? 'Loading…' : 'Load Sticks'}
                </button>
              </div>
            );
          })}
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
        className={`border border-dashed rounded-md px-2.5 py-2 transition-colors ${
          isDraggingCif
            ? 'border-[#1D4ED8] bg-[#1D4ED8]/5'
            : 'border-[#C7CBD4] bg-[#F7F7F5]/70 hover:border-[#94A3B8]'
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
            <p className="text-xs font-medium text-[#111318]">Load Local .cif</p>
            <p className="text-[11px] text-[#5A6070]">Drop CIF 1.1 or browse</p>
          </div>
          <button
            type="button"
            disabled={atLimit}
            onClick={() => cifInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#111318] bg-white border border-[#E2E4E9] rounded hover:bg-[#F7F7F5] hover:border-[#94A3B8] disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
            <span>Load .cif</span>
          </button>
        </div>
      </div>

      {/* Loaded COD / CIF Reference Overlays */}
      {loadedPhases.length > 0 && (
        <div className="space-y-2 pt-1" data-testid="loaded-cif-phases">
          <div className="text-[11px] font-semibold text-[#5A6070]">
            Active Reference Stick Overlays ({loadedPhases.length}/3)
          </div>
          {loadedPhases.map((phase) => {
            const match = phaseMatchScores[phase.id];
            const scoreTone =
              match && match.total > 0
                ? match.scorePct >= 70
                  ? 'text-[#0F766E] bg-[#0F766E]/10 border-[#0F766E]/30'
                  : match.scorePct >= 40
                  ? 'text-[#B45309] bg-[#B45309]/10 border-[#B45309]/30'
                  : 'text-[#5A6070] bg-white border-[#E2E4E9]'
                : 'text-[#5A6070] bg-white border-[#E2E4E9]';

            return (
              <div
                key={phase.id}
                className="p-2.5 bg-[#F7F7F5] border border-[#E2E4E9] rounded space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs mt-1 shrink-0"
                      style={{ backgroundColor: phase.color }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-xs font-semibold text-[#111318]">
                          {phase.formula}
                        </span>
                        {match && match.total > 0 && (
                          <span
                            data-testid={`phase-match-score-${phase.id}`}
                            title={`${match.matched}/${match.total} top reference sticks (I ≥ 10%) within ±0.25° of detected experimental peaks`}
                            className={`px-1.5 py-0.2 text-[10px] font-mono font-semibold tabular-nums border rounded ${scoreTone}`}
                          >
                            {match.scorePct}% match
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-[#5A6070]">
                          {phase.spaceGroup}
                        </span>
                      </div>
                    <div className="text-[10px] font-mono text-[#5A6070] flex items-center gap-1.5 flex-wrap">
                      <span>{phase.peaks.length} sticks</span>
                      <span>·</span>
                      {phase.codId ? (
                        <a
                          href={buildCodEntryUrl(phase.codId)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#1D4ED8] hover:underline inline-flex items-center gap-0.5"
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

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onTogglePhaseVisible(phase.id)}
                    aria-label={`${phase.visible ? 'Hide' : 'Show'} ${phase.formula} reference sticks`}
                    className="p-1 text-[#5A6070] hover:text-[#111318] rounded"
                  >
                    {phase.visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemovePhase(phase.id)}
                    aria-label={`Remove ${phase.formula} reference phase`}
                    className="p-1 text-[#5A6070] hover:text-[#DC2626] rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[10px] text-[#5A6070] shrink-0">Scale</label>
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
                <span className="font-mono text-[10px] text-[#5A6070] w-8 text-right">
                  {Math.round(phase.scale * 100)}%
                </span>
              </div>

                <button
                  type="button"
                  onClick={() => downloadStickCsv(phase, activeLambda, activeRadLabel)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1 text-[11px] font-medium text-[#111318] bg-white border border-[#E2E4E9] hover:border-[#1D4ED8] hover:text-[#1D4ED8] rounded transition-colors"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  <span>Save as CSV Stick List</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </SidebarSection>
  );
};
