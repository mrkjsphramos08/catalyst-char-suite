import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  RRUFF_BUILTIN_LIBRARY,
  type RruffCategory,
  type RruffReferencePhase,
} from '../data/rruffLibrary';
import {
  parseRruffTxt,
  scoreRruffPhaseMatch,
  type RruffMatchResult,
  type RruffParsedSpectrum,
  type RruffReferencePeak,
} from '../math/rruff';
import { detectRamanPeaks, preprocessRamanSpectrum } from '../math/raman';
import type { Point2D } from '../math/regression';
import { SegmentedControl, SidebarSection } from './ControlPrimitives';

export type RamanRefDisplayStyle = 'sticks' | 'curve';

export interface LoadedRamanReference {
  id: string;
  phaseId: string;
  name: string;
  formula: string;
  spaceGroup: string;
  rruffId?: string;
  color: string;
  visible: boolean;
  scale: number; // 0.2..1.0
  peaks: RruffReferencePeak[];
  rawPoints?: Point2D[];
  isCustom?: boolean;
}

export const RAMAN_REF_COLORS = ['#0F766E', '#B45309', '#6D28D9'];

const QUICK_SEARCH_CHIPS = ['LiCoO2', 'Co3O4', 'TiO2', 'Li2CO3'] as const;

type CategoryFilter =
  | 'All'
  | 'Oxide'
  | 'Battery'
  | 'Carbon'
  | 'Support'
  | 'Carbonate'
  | 'Custom';

const CATEGORY_PILLS: Array<{ id: CategoryFilter; label: string; match?: RruffCategory }> = [
  { id: 'All', label: 'All' },
  { id: 'Oxide', label: 'Oxide', match: 'Oxide' },
  { id: 'Battery', label: 'Battery', match: 'Battery / Layered' },
  { id: 'Carbon', label: 'Carbon', match: 'Carbon' },
  { id: 'Support', label: 'Support', match: 'Support / Mineral' },
  { id: 'Carbonate', label: 'Carbonate', match: 'Carbonate / Sulfide' },
  { id: 'Custom', label: 'Custom', match: 'Custom' },
];

interface PendingImportedRruff {
  parsed: RruffParsedSpectrum;
  extractedPeaks: RruffReferencePeak[];
  saved: boolean;
}

interface RruffReferencePanelProps {
  detectedPeakShifts: number[];
  customLibrary: RruffReferencePhase[];
  loadedRefs: LoadedRamanReference[];
  refDisplayStyle: RamanRefDisplayStyle;
  onChangeRefDisplayStyle: (style: RamanRefDisplayStyle) => void;
  onAddReference: (phase: Omit<LoadedRamanReference, 'color'>) => void;
  onToggleRefVisible: (id: string) => void;
  onUpdateRefScale: (id: string, scale: number) => void;
  onRemoveRef: (id: string) => void;
  onSaveCustomPhase: (phase: RruffReferencePhase) => void;
  onDeleteCustomPhase: (phaseId: string) => void;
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

function matchDotColor(scorePct: number): string {
  if (scorePct >= 70) return '#0F766E';
  if (scorePct >= 40) return '#B45309';
  return '#8A8A84';
}

export const RruffReferencePanel: React.FC<RruffReferencePanelProps> = ({
  detectedPeakShifts,
  customLibrary,
  loadedRefs,
  refDisplayStyle,
  onChangeRefDisplayStyle,
  onAddReference,
  onToggleRefVisible,
  onUpdateRefScale,
  onRemoveRef,
  onSaveCustomPhase,
  onDeleteCustomPhase,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [rankByMatch, setRankByMatch] = useState(true);
  const [isDraggingRruff, setIsDraggingRruff] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImportedRruff | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const atLimit = loadedRefs.length >= 3;
  const loadedPhaseIds = useMemo(
    () => new Set(loadedRefs.map((r) => r.phaseId)),
    [loadedRefs]
  );

  // Combine built-in 26 phases + persisted custom phases
  const allPhases = useMemo<RruffReferencePhase[]>(
    () => [...customLibrary, ...RRUFF_BUILTIN_LIBRARY],
    [customLibrary]
  );

  // Compute match score for every phase against active spectrum's detected Raman peaks
  const matchScores = useMemo(() => {
    const map = new Map<string, RruffMatchResult>();
    for (const phase of allPhases) {
      map.set(phase.id, scoreRruffPhaseMatch(phase.peaks, detectedPeakShifts, 15, 15));
    }
    return map;
  }, [allPhases, detectedPeakShifts]);

  // Filter by category + live search (text OR numeric shift ±15 cm⁻¹) and sort by match %
  const filteredPhases = useMemo(() => {
    const q = searchQuery.trim();
    const qLower = q.toLowerCase();
    const numericShift = /^\d+(?:\.\d+)?$/.test(q) ? Number(q) : null;
    const activeCatObj = CATEGORY_PILLS.find((c) => c.id === categoryFilter);

    const list = allPhases.filter((phase) => {
      if (activeCatObj?.match && phase.category !== activeCatObj.match) {
        return false;
      }
      if (!q) return true;

      if (numericShift !== null && Number.isFinite(numericShift)) {
        const hasPeakNear = phase.peaks.some((p) => Math.abs(p.shift - numericShift) <= 15);
        if (hasPeakNear) return true;
      }

      const haystack = `${phase.name} ${phase.formula} ${phase.spaceGroup} ${
        phase.rruffId ?? ''
      } ${phase.category}`.toLowerCase();
      return haystack.includes(qLower);
    });

    if (rankByMatch && detectedPeakShifts.length > 0) {
      return [...list].sort((a, b) => {
        const sA = matchScores.get(a.id)?.scorePct ?? 0;
        const sB = matchScores.get(b.id)?.scorePct ?? 0;
        if (sB !== sA) return sB - sA;
        const mA = matchScores.get(a.id)?.matchedCount ?? 0;
        const mB = matchScores.get(b.id)?.matchedCount ?? 0;
        if (mB !== mA) return mB - mA;
        return a.name.localeCompare(b.name);
      });
    }

    return list;
  }, [allPhases, searchQuery, categoryFilter, rankByMatch, detectedPeakShifts.length, matchScores]);

  const handleLoadPhase = (phase: RruffReferencePhase) => {
    if (atLimit || loadedPhaseIds.has(phase.id)) return;
    onAddReference({
      id: `ref-${phase.id}-${Date.now()}`,
      phaseId: phase.id,
      name: phase.name,
      formula: phase.formula,
      spaceGroup: phase.spaceGroup,
      rruffId: phase.rruffId,
      visible: true,
      scale: 0.85,
      peaks: phase.peaks,
      isCustom: phase.isCustom,
    });
  };

  const handleImportRruffFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const parsed = parseRruffTxt(text, file.name);

        // Preprocess to extract top canonical peaks (prominence >= 10%)
        const pre = preprocessRamanSpectrum(parsed.points, {
          sgWindow: 5,
          baselineMode: parsed.processingState === 'Processed' ? 'none' : 'modpoly',
          modPolyDegree: 3,
          normalize: false,
        });
        const detected = detectRamanPeaks({
          points: pre.processed,
          prominencePct: 10,
          referenceModes: [],
        });

        const extractedPeaks: RruffReferencePeak[] =
          detected.length > 0
            ? detected.slice(0, 10).map((pk) => ({
                shift: Number(pk.shiftCm.toFixed(1)),
                relIntensity: Math.max(5, Math.round(pk.relIntensityPct)),
                mode: `${Math.round(pk.shiftCm)}`,
              }))
            : [
                {
                  shift: Number(
                    pre.processed.reduce((best, pt) => (pt.y > best.y ? pt : best), pre.processed[0]).x.toFixed(1)
                  ),
                  relIntensity: 100,
                },
              ];

        setImportError(null);
        setPendingImport({ parsed, extractedPeaks, saved: false });

        // Overlay immediately if under the 3-phase limit
        if (!atLimit) {
          const phaseId = `imported-${parsed.rruffId || Date.now()}`;
          onAddReference({
            id: `ref-${phaseId}-${Date.now()}`,
            phaseId,
            name: parsed.rruffId ? `${parsed.name} (${parsed.rruffId})` : parsed.name,
            formula: parsed.formula || 'Imported RRUFF',
            spaceGroup: parsed.laserNm ? `${parsed.laserNm} nm` : 'RRUFF',
            rruffId: parsed.rruffId || undefined,
            visible: true,
            scale: 0.85,
            peaks: extractedPeaks,
            rawPoints: parsed.points,
            isCustom: true,
          });
        }
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : `Could not parse RRUFF file "${file.name}".`
        );
      }
    };
    reader.onerror = () => {
      setImportError(`Could not read "${file.name}".`);
    };
    reader.readAsText(file);
  };

  const handleSavePendingToLibrary = () => {
    if (!pendingImport || pendingImport.saved) return;
    const { parsed, extractedPeaks } = pendingImport;
    const newPhase: RruffReferencePhase = {
      id: `custom-${parsed.rruffId || parsed.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`,
      name: parsed.name,
      formula: parsed.formula || 'Custom',
      spaceGroup: parsed.laserNm ? `${parsed.laserNm} nm` : 'Custom',
      category: 'Custom',
      rruffId: parsed.rruffId || undefined,
      laserNm: parsed.laserNm,
      locality: parsed.locality || undefined,
      isCustom: true,
      peaks: extractedPeaks,
    };
    onSaveCustomPhase(newPhase);
    setPendingImport((prev) => (prev ? { ...prev, saved: true } : null));
  };

  return (
    <SidebarSection
      title="RRUFF Reference Library"
      action={
        <span className="font-mono text-[10px] text-[#8A8A84] tabular-nums">
          {loadedRefs.length}/3 active
        </span>
      }
    >
      <div className="space-y-2.5" data-testid="rruff-reference-panel">
        {/* Search Input + Quick Chips */}
        <div className="space-y-1.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#8A8A84] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search RRUFF reference phases"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Name, formula, SG, or shift (e.g. 691)"
              className="w-full h-7 pl-7 pr-7 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] placeholder:text-[#8A8A84] focus:outline-none focus:border-[#18181B]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear RRUFF search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8A8A84] hover:text-[#141413]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* 4 Quick-Search Chips */}
          <div
            className="grid grid-cols-4 gap-1"
            role="group"
            aria-label="Quick RRUFF phase searches"
          >
            {QUICK_SEARCH_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setCategoryFilter('All');
                  setSearchQuery(chip);
                }}
                className="h-6 px-1 text-[10px] font-mono bg-white hover:bg-[#EFEFEC] text-[#141413] border border-[#D4D4CE] rounded transition-colors truncate"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Category Filters */}
          <div
            className="flex flex-wrap gap-1 pt-0.5"
            role="group"
            aria-label="Filter RRUFF library by category"
          >
            {CATEGORY_PILLS.map((cat) => {
              const active = categoryFilter === cat.id;
              const customSuffix =
                cat.id === 'Custom' && customLibrary.length > 0
                  ? ` (${customLibrary.length})`
                  : '';
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-1.5 py-0.5 text-[10px] rounded-[3px] border transition-colors ${
                    active
                      ? 'bg-white text-[#141413] font-semibold border-[#18181B] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                      : 'bg-[#EBEBE6]/70 text-[#575753] border-transparent hover:text-[#141413] hover:bg-white'
                  }`}
                >
                  {cat.label}
                  {customSuffix}
                </button>
              );
            })}
          </div>
        </div>

        {/* Rank by Match % Toggle */}
        <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
          <span>Rank by Match %</span>
          <input
            type="checkbox"
            checked={rankByMatch}
            disabled={detectedPeakShifts.length === 0}
            onChange={(e) => setRankByMatch(e.target.checked)}
            className="w-3.5 h-3.5"
          />
        </label>

        {/* Scrollable Phase Library List */}
        <div
          className="border border-[#E4E4E0] rounded bg-white overflow-hidden"
          data-testid="rruff-library-list"
        >
          <div className="flex items-center justify-between px-2.5 py-1 bg-[#FAFAF9] border-b border-[#E4E4E0] text-[10px] text-[#575753]">
            <span>
              {filteredPhases.length} of {allPhases.length} phases
            </span>
            <span className="font-mono text-[var(--ink-muted)]">±15 cm⁻¹ tol.</span>
          </div>

          {filteredPhases.length === 0 ? (
            <div className="px-2.5 py-3 text-[11px] text-[#575753]">
              No library phases match “{searchQuery || categoryFilter}”.
            </div>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y divide-[#E4E4E0]">
              {filteredPhases.map((phase) => {
                const match = matchScores.get(phase.id);
                const isLoaded = loadedPhaseIds.has(phase.id);
                const topShifts = [...phase.peaks]
                  .sort((a, b) => b.relIntensity - a.relIntensity)
                  .slice(0, 3)
                  .map((p) => `${Math.round(p.shift)}`)
                  .join(', ');

                return (
                  <div
                    key={phase.id}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 hover:bg-[#FAFAF9] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] font-medium text-[#141413] truncate">
                          {phase.name}
                        </span>
                        {match && detectedPeakShifts.length > 0 && (
                          <span
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-[#141413] shrink-0 tabular-nums"
                            title={`${match.matchedCount}/${match.totalSignificant} significant peaks matched within ±15 cm⁻¹`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: matchDotColor(match.scorePct) }}
                              aria-hidden="true"
                            />
                            <span>{match.scorePct}%</span>
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[10px] text-[var(--ink-muted)] mt-0.5">
                        <span className="font-mono font-medium text-[#575753]">
                          {renderFormulaWithSubscripts(phase.formula)}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{phase.spaceGroup}</span>
                        {phase.rruffId && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-[#575753]">{phase.rruffId}</span>
                          </>
                        )}
                        <span className="font-mono text-[9.5px] text-[var(--ink-muted)] truncate">
                          [{topShifts} cm⁻¹]
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {phase.isCustom && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomPhase(phase.id)}
                          aria-label={`Delete custom phase ${phase.name}`}
                          title="Remove from Custom Library"
                          className="p-1 text-[var(--ink-muted)] hover:text-[#C81E1E] rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isLoaded || atLimit}
                        onClick={() => handleLoadPhase(phase)}
                        aria-label={`Overlay ${phase.name}`}
                        className={`inline-flex items-center gap-0.5 h-6 px-2 text-[10.5px] font-medium rounded border transition-colors ${
                          isLoaded
                            ? 'bg-[#F7F7F5] text-[#575753] border-[#E4E4E0]'
                            : 'bg-white text-[#141413] border-[#D4D4CE] hover:bg-[#18181B] hover:text-white hover:border-[#18181B] disabled:opacity-45'
                        }`}
                      >
                        {isLoaded ? (
                          <>
                            <Check className="w-3 h-3" aria-hidden="true" />
                            <span>Added</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3 h-3" aria-hidden="true" />
                            <span>Add</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Overlay Display Mode + Active Loaded References */}
        {loadedRefs.length > 0 && (
          <div className="space-y-2 pt-1" data-testid="rruff-active-overlays">
            <div>
              <span className="block text-[11px] text-[#575753] mb-1">
                Reference Overlay Mode
              </span>
              <SegmentedControl
                ariaLabel="Raman reference overlay style"
                value={refDisplayStyle}
                onChange={onChangeRefDisplayStyle}
                options={[
                  { value: 'sticks', label: 'Reference Sticks' },
                  { value: 'curve', label: 'Simulated Curve' },
                ]}
              />
            </div>

            <div className="space-y-1.5">
              {loadedRefs.map((ref) => {
                const match = scoreRruffPhaseMatch(ref.peaks, detectedPeakShifts, 15, 15);
                return (
                  <div
                    key={ref.id}
                    className="px-2.5 py-2 bg-white border border-[#E4E4E0] rounded space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: ref.color }}
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-[#141413] truncate">
                            {ref.name}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-[#575753]">
                            <span className="font-mono">
                              {renderFormulaWithSubscripts(ref.formula)}
                            </span>
                            {detectedPeakShifts.length > 0 && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#141413] tabular-nums">
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: matchDotColor(match.scorePct) }}
                                  aria-hidden="true"
                                />
                                <span>{match.scorePct}% match</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleRefVisible(ref.id)}
                          aria-label={ref.visible ? `Hide ${ref.name}` : `Show ${ref.name}`}
                          className="p-1 text-[#575753] hover:text-[#141413] rounded"
                        >
                          {ref.visible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveRef(ref.id)}
                          aria-label={`Remove ${ref.name}`}
                          className="p-1 text-[#575753] hover:text-[#C81E1E] rounded"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-[10px] text-[#575753]">
                      <span className="shrink-0">Height</span>
                      <input
                        type="range"
                        aria-label={`${ref.name} height scale`}
                        min={0.2}
                        max={1}
                        step={0.05}
                        value={ref.scale}
                        onChange={(e) => onUpdateRefScale(ref.id, Number(e.target.value))}
                        className="flex-1"
                      />
                      <span className="font-mono tabular-nums w-8 text-right">
                        {Math.round(ref.scale * 100)}%
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Local RRUFF .txt Import Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingRruff(true);
          }}
          onDragLeave={() => setIsDraggingRruff(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingRruff(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleImportRruffFile(file);
          }}
          className={`border rounded px-2.5 py-2 transition-colors ${
            isDraggingRruff
              ? 'border-[#18181B] bg-[#EFEFEC]'
              : 'border-[#D4D4CE] bg-white hover:border-[#8A8A84]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.csv,.xy,text/plain"
            aria-label="Import RRUFF .txt spectrum"
            id="rruff-import-input"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportRruffFile(file);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#141413] truncate">Import RRUFF .txt</p>
              <p className="text-[10px] font-mono text-[var(--ink-muted)] truncate">
                Drop official ASCII &amp; save peaks
              </p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[#141413] bg-white border border-[#D4D4CE] rounded hover:bg-[#EFEFEC] shrink-0"
            >
              <Upload className="w-3 h-3 text-[#575753]" aria-hidden="true" />
              <span>Import</span>
            </button>
          </div>
        </div>

        {importError && (
          <div
            role="alert"
            className="px-2.5 py-1.5 text-[11px] text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded"
          >
            {importError}
          </div>
        )}

        {/* Imported RRUFF Summary + One-Click "Save to My Library" */}
        {pendingImport && (
          <div
            className="px-2.5 py-2 bg-white border border-[#D4D4CE] rounded space-y-1.5"
            data-testid="rruff-pending-import"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#141413] truncate">
                  {pendingImport.parsed.name}
                  {pendingImport.parsed.rruffId ? ` (${pendingImport.parsed.rruffId})` : ''}
                </div>
                <div className="text-[10px] font-mono text-[#575753]">
                  {pendingImport.extractedPeaks.length} peaks extracted
                  {pendingImport.parsed.laserNm ? ` · ${pendingImport.parsed.laserNm} nm` : ''}
                  {pendingImport.parsed.formula ? ` · ${pendingImport.parsed.formula}` : ''}
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss imported RRUFF banner"
                onClick={() => setPendingImport(null)}
                className="text-[#575753] hover:text-[#141413]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={pendingImport.saved}
              onClick={handleSavePendingToLibrary}
              className={`w-full h-7 inline-flex items-center justify-center gap-1.5 px-2.5 text-[11px] font-medium rounded border transition-colors ${
                pendingImport.saved
                  ? 'bg-[#F7F7F5] text-[#575753] border-[#E4E4E0]'
                  : 'bg-[#18181B] text-white border-[#18181B] hover:bg-[#27272A]'
              }`}
            >
              {pendingImport.saved ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Saved to Custom Library</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save to My Library</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* External RRUFF Link */}
        <div className="pt-0.5">
          <a
            href="https://www.rruff.net/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-[#575753] hover:text-[#141413] underline decoration-[#D4D4CE]"
          >
            <span>Download official spectra at rruff.net</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>
      </div>
    </SidebarSection>
  );
};
