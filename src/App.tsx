import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  HelpCircle,
  Pencil,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { XrdModule } from './modules/XrdModule';
import { RamanModule } from './modules/RamanModule';
import { FtirModule } from './modules/FtirModule';
import { TaucModule } from './modules/TaucModule';
import { BetModule } from './modules/BetModule';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { ToastProvider, useToast } from './components/ToastProvider';
import { FileImportProvider, useFileImport } from './context/FileImportContext';
import { SampleDossierModal } from './components/SampleDossierModal';
import { AppShell } from './components/ui';
import { simulatePowderXrdFromCif } from './math/cifXrd';
import { isJcampText, parseJcampDx } from './math/jcamp';
import { isRruffText, parseRruffTxt } from './math/rruff';
import type { ModuleId } from './utils/workspace';

const MODULES: Array<{ id: ModuleId; label: string; shortLabel: string; keyNum: string }> = [
  { id: 'xrd', label: 'XRD', shortLabel: 'XRD', keyNum: '1' },
  { id: 'raman', label: 'Raman', shortLabel: 'Raman', keyNum: '2' },
  { id: 'ftir', label: 'FTIR', shortLabel: 'FTIR', keyNum: '3' },
  { id: 'tauc', label: 'UV-Vis / Tauc', shortLabel: 'UV-Vis', keyNum: '4' },
  { id: 'bet', label: 'BET', shortLabel: 'BET', keyNum: '5' },
];

const COD_REF_COLORS = ['#DC2626', '#0F766E', '#7C3AED'];

const SHORTCUT_ITEMS: Array<{ keys: string; desc: string }> = [
  { keys: '1 – 5', desc: 'Switch active module (XRD · Raman · FTIR · UV-Vis · BET)' },
  { keys: 'R', desc: 'Reset plot zoom & pan to full scale' },
  { keys: 'Esc', desc: 'Close modal/popover or exit Select Window mode' },
  { keys: 'Shift + Drag', desc: 'Draw shaded fit window directly on plot' },
  { keys: 'Drag edges', desc: 'Resize dashed window boundaries in real time' },
  { keys: 'Double-click', desc: 'Instant zoom reset on any plot canvas' },
  { keys: 'Scroll wheel', desc: 'Zoom centered at crosshair cursor' },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (target.isContentEditable) return true;
  return false;
}

const WorkbenchShell: React.FC = () => {
  const [activeModule, setActiveModule] = useState<ModuleId>('xrd');
  const [dossierOpen, setDossierOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isCanvasDragActive, setIsCanvasDragActive] = useState(false);

  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const shortcutsRef = useRef<HTMLDivElement | null>(null);

  const {
    sampleMetadata,
    storageStatus,
    updateSampleMetadata,
    setXrdState,
    setRamanState,
    setFtirState,
    exportSessionFile,
    importSessionJson,
    resetWorkspace,
  } = useWorkspace();

  const { showToast } = useToast();
  const { importTabularText, getModuleDropHandler } = useFileImport();

  const activeModuleMeta = MODULES.find((m) => m.id === activeModule) ?? MODULES[0];

  useEffect(() => {
    if (isEditingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [isEditingName]);

  // Close shortcuts popover on outside click
  useEffect(() => {
    if (!shortcutsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (shortcutsRef.current && !shortcutsRef.current.contains(e.target as Node)) {
        setShortcutsOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [shortcutsOpen]);

  // Global keyboard shortcuts (1-5, R, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

      if (e.key === 'Escape') {
        if (dossierOpen) {
          setDossierOpen(false);
          return;
        }
        if (resetConfirmOpen) {
          setResetConfirmOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        window.dispatchEvent(new CustomEvent('phaselab:escape'));
        return;
      }

      if (dossierOpen) return;

      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const targetMod = MODULES[idx];
        if (targetMod) {
          e.preventDefault();
          setActiveModule(targetMod.id);
        }
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('phaselab:reset-zoom'));
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dossierOpen, resetConfirmOpen, shortcutsOpen]);

  const startEditName = () => {
    setDraftName(sampleMetadata.sampleName);
    setIsEditingName(true);
  };

  const commitEditName = () => {
    const trimmed = draftName.trim();
    updateSampleMetadata({ sampleName: trimmed || 'Sample-01' });
    setIsEditingName(false);
  };

  const handleSaveSession = () => {
    const { filename, json } = exportSessionFile();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast({ message: 'Saved workspace session', detail: filename });
  };

  const handleLoadSessionText = useCallback(
    (text: string, fileName: string) => {
      const res = importSessionJson(text);
      if (res.ok) {
        showToast({
          message: `Restored session "${res.sampleName}"`,
          detail: `${fileName} · all 5 modules updated`,
        });
      } else {
        showToast({
          message: `Could not load ${fileName}`,
          detail: res.error,
          tone: 'error',
        });
      }
    },
    [importSessionJson, showToast]
  );

  const handleLoadSessionFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      handleLoadSessionText(text, file.name);
    };
    reader.onerror = () => {
      showToast({ message: `Could not read "${file.name}"`, tone: 'error' });
    };
    reader.readAsText(file);
  };

  const handleConfirmReset = () => {
    resetWorkspace();
    setResetConfirmOpen(false);
    showToast({
      message: 'Workspace reset to defaults',
      detail: 'Restored built-in presets across all 5 modules',
    });
  };

  // Full-canvas intelligent file drop router
  const handleCanvasFileDrop = useCallback(
    (file: File) => {
      const lower = file.name.toLowerCase();
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';

        // 1. .phaselab.json or workspace JSON
        if (lower.endsWith('.phaselab.json') || (lower.endsWith('.json') && text.includes('"modules"'))) {
          handleLoadSessionText(text, file.name);
          return;
        }

        // 2. .cif -> parse into XRD reference stick overlay
        if (lower.endsWith('.cif') || /_cell_length_a\b/.test(text)) {
          try {
            const sim = simulatePowderXrdFromCif(text, {
              lambdaAngstrom: 1.5406,
              twoThetaMin: 10,
              twoThetaMax: 80,
            });
            if (sim.peaks.length === 0) {
              throw new Error('No allowed reflections fell within 10°–80°.');
            }
            const baseName = file.name.replace(/\.cif$/i, '');
            const formula = sim.parsed.formula !== 'Unknown Phase' ? sim.parsed.formula : baseName;
            setXrdState((prev) => {
              if (prev.loadedRefPhases.length >= 3) {
                return prev;
              }
              const used = new Set(prev.loadedRefPhases.map((p) => p.color));
              const nextColor = COD_REF_COLORS.find((c) => !used.has(c)) ?? COD_REF_COLORS[0];
              return {
                ...prev,
                loadedRefPhases: [
                  ...prev.loadedRefPhases,
                  {
                    id: `cif-${Date.now()}`,
                    formula,
                    name: sim.parsed.name !== 'Unknown Phase' ? sim.parsed.name : baseName,
                    spaceGroup: sim.parsed.spaceGroup,
                    codId: sim.parsed.codId,
                    sourceLabel: file.name,
                    visible: true,
                    scale: 0.9,
                    peaks: sim.peaks,
                    expandedAtomCount: sim.parsed.expandedSites.length,
                    color: nextColor,
                  },
                ],
              };
            });
            setActiveModule('xrd');
            showToast({
              message: `Loaded CIF reference: ${formula}`,
              detail: `${sim.peaks.length} reflections · ${sim.parsed.spaceGroup}`,
            });
          } catch (err) {
            showToast({
              message: `Could not parse CIF ${file.name}`,
              detail: err instanceof Error ? err.message : 'Invalid CIF format',
              tone: 'error',
            });
          }
          return;
        }

        // 3. JCAMP-DX (.jdx / .dx) -> route to FTIR
        if (isJcampText(text, file.name)) {
          try {
            const spec = parseJcampDx(text);
            const yLabel =
              spec.yMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)';
            setFtirState((prev) => ({
              ...prev,
              uploaded: {
                fileName: file.name,
                table: {
                  headers: ['Wavenumber (cm⁻¹)', yLabel],
                  rows: spec.points.map((p) => [p.x, p.y]),
                  columnCount: 2,
                  delimiterLabel: `JCAMP-DX (${spec.yMode === 'transmittance' ? '%T' : 'Abs'})`,
                  skippedHeaderLines: 0,
                },
                xCol: 0,
                yCol: 1,
                points: spec.points,
                jcamp: spec,
              },
              sourceMode: spec.yMode,
              displayMode: spec.yMode,
            }));
            setActiveModule('ftir');
            showToast({
              message: `Loaded JCAMP-DX into FTIR`,
              detail: `${file.name} · ${spec.points.length.toLocaleString()} pts`,
            });
          } catch (err) {
            showToast({
              message: `Could not parse JCAMP-DX ${file.name}`,
              detail: err instanceof Error ? err.message : 'Invalid JCAMP-DX',
              tone: 'error',
            });
          }
          return;
        }

        // 4. RRUFF ASCII .txt -> route to Raman
        if (isRruffText(text, file.name)) {
          try {
            const rruff = parseRruffTxt(text, file.name);
            const rruffUpload = {
              fileName: file.name,
              table: {
                headers: ['Raman Shift (cm⁻¹)', 'Intensity'],
                rows: rruff.points.map((p) => [p.x, p.y]),
                columnCount: 2,
                delimiterLabel: rruff.rruffId ? `RRUFF (${rruff.rruffId})` : 'RRUFF ASCII',
                skippedHeaderLines: 0,
              },
              xCol: 0,
              yCol: 1,
              points: rruff.points,
              rruff,
            };
            const label =
              rruff.name && rruff.name !== 'Unknown Mineral'
                ? `${rruff.name}${rruff.rruffId ? ` (${rruff.rruffId})` : ''}`
                : file.name.replace(/\.[^.]+$/, '');
            setRamanState((prev) => {
              let nextLaserMode = prev.laserMode;
              let nextCustomLaser = prev.customLaserNm;
              if (rruff.laserNm) {
                if (rruff.laserNm === 532 || rruff.laserNm === 633 || rruff.laserNm === 785) {
                  nextLaserMode = String(rruff.laserNm) as '532' | '633' | '785';
                } else {
                  nextLaserMode = 'custom';
                  nextCustomLaser = rruff.laserNm;
                }
              }
              return {
                ...prev,
                datasets: [
                  {
                    id: 'raman-slot-1',
                    label,
                    presetId: null,
                    uploaded: rruffUpload,
                    points: rruff.points,
                  },
                  ...prev.datasets.slice(1),
                ],
                laserMode: nextLaserMode,
                customLaserNm: nextCustomLaser,
              };
            });
            setActiveModule('raman');
            showToast({
              message: `Loaded RRUFF spectrum into Raman`,
              detail: `${file.name} · ${rruff.points.length.toLocaleString()} pts`,
            });
          } catch (err) {
            showToast({
              message: `Could not parse RRUFF ${file.name}`,
              detail: err instanceof Error ? err.message : 'Invalid RRUFF file',
              tone: 'error',
            });
          }
          return;
        }

        // 5. Generic tabular file -> route into currently active module (with automatic 3+ col mapper)
        const handler = getModuleDropHandler(activeModule);
        if (!handler) {
          showToast({ message: `Unable to route ${file.name}`, tone: 'error' });
          return;
        }
        importTabularText(text, file.name, {
          moduleHint: handler.moduleId,
          xLabelHint: handler.xLabelHint,
          yLabelHint: handler.yLabelHint,
          onDataLoaded: (points, confirmedName) => {
            handler.onTabularData(points, confirmedName);
          },
        });
      };
      reader.onerror = () => {
        showToast({ message: `Could not read "${file.name}"`, tone: 'error' });
      };
      reader.readAsText(file);
    },
    [
      activeModule,
      getModuleDropHandler,
      handleLoadSessionText,
      importTabularText,
      setFtirState,
      setRamanState,
      setXrdState,
      showToast,
    ]
  );

  const statusText =
    storageStatus === 'full'
      ? 'Saved'
      : storageStatus === 'settings-only'
      ? 'Settings saved'
      : null;

  const dropOverlay = isCanvasDragActive ? (
    <div
      data-testid="canvas-drop-overlay"
      className="fixed inset-0 z-50 pointer-events-none bg-white/90 backdrop-blur-[1px] flex items-center justify-center p-6"
    >
      <div className="w-full max-w-md border-2 border-dashed border-[var(--cta-bg)] bg-[var(--bg-subtle)] rounded-[var(--radius-popover)] px-6 py-8 text-center shadow-lg space-y-2">
        <div className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-control)] bg-[var(--bg-canvas)] border border-[var(--border-control)] mx-auto">
          <Upload className="w-4 h-4 text-[var(--ink-primary)]" aria-hidden="true" />
        </div>
        <div className="text-sm font-semibold text-[var(--ink-primary)]">
          Drop file to load into {activeModuleMeta.label}
        </div>
        <p className="text-[11px] font-mono text-[var(--ink-secondary)]">
          .xy · .csv · .tsv · .ras · .txt · .cif (XRD) · .jdx (FTIR) · .phaselab.json
        </p>
      </div>
    </div>
  ) : null;

  const headerContent = (
    <>
      {/* Left: Brand Title / Inline-Editable Sample Name + Muted Saved Indicator */}
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        <span className="text-sm font-semibold tracking-tight text-[var(--ink-primary)] whitespace-nowrap shrink-0">
          PhaseLab
        </span>
        <span className="text-[var(--border-control)] select-none hidden sm:inline" aria-hidden="true">
          /
        </span>

        {isEditingName ? (
          <input
            ref={nameInputRef}
            type="text"
            aria-label="Edit Sample Name"
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitEditName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitEditName();
              if (e.key === 'Escape') setIsEditingName(false);
            }}
            className="w-32 sm:w-40 h-7 px-1.5 text-xs font-mono font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--cta-bg)] rounded-[var(--radius-control)] focus:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={startEditName}
            aria-label={`Sample name: ${sampleMetadata.sampleName}. Click to rename`}
            title="Click to rename sample"
            className="group inline-flex items-center gap-1.5 max-w-[140px] sm:max-w-[175px] px-1.5 py-0.5 text-xs font-mono font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
          >
            <span className="truncate">{sampleMetadata.sampleName}</span>
            <Pencil
              className="w-3 h-3 text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)] shrink-0"
              aria-hidden="true"
            />
          </button>
        )}

        {statusText && (
          <span
            data-testid="storage-status"
            className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono text-[var(--ink-muted)] ml-1 whitespace-nowrap"
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: 'var(--status-pass)' }}
              aria-hidden="true"
            />
            <span>{statusText}</span>
          </span>
        )}
      </div>

      {/* Center: Full-Height Module Tabs with Sharp 2px Active Indicator */}
      <nav
        role="tablist"
        aria-label="Characterization Modules"
        className="flex items-center h-full gap-1 sm:gap-2 overflow-x-auto"
      >
        {MODULES.map((mod) => {
          const isActive = activeModule === mod.id;
          return (
            <button
              key={mod.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              title={`${mod.label} (Shortcut: ${mod.keyNum})`}
              onClick={() => setActiveModule(mod.id)}
              className={`relative h-full px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center ${
                isActive
                  ? 'text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <span className="hidden md:inline">{mod.label}</span>
              <span className="md:hidden">{mod.shortLabel}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--ink-primary)]"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Minimal Ghost Buttons + ? Shortcuts + 1px Divider + Primary CTA Sample Dossier */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={handleSaveSession}
          title="Save workspace session (.phaselab.json)"
          className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Save</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.phaselab.json,application/json"
          aria-label="Load .phaselab.json session file"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleLoadSessionFile(file);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Load workspace session (.phaselab.json) or drop anywhere on canvas"
          className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Load</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setShortcutsOpen(false);
              setResetConfirmOpen((v) => !v);
            }}
            aria-expanded={resetConfirmOpen}
            title="Reset all 5 modules to default presets"
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--status-error)] hover:bg-[#FEF2F2] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Reset</span>
          </button>

          {resetConfirmOpen && (
            <div
              role="dialog"
              aria-label="Confirm workspace reset"
              data-testid="reset-confirm-popover"
              className="absolute right-0 mt-1.5 w-64 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-lg p-3 z-40 space-y-2.5"
            >
              <p className="text-xs text-[var(--ink-primary)] leading-snug">
                Reset sample metadata and restore default presets across all 5 modules?
              </p>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(false)}
                  className="h-7 px-2.5 text-xs font-medium text-[var(--ink-secondary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  className="h-7 px-2.5 text-xs font-medium text-white bg-[var(--status-error)] hover:opacity-90 rounded-[var(--radius-control)]"
                >
                  Reset All
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Keyboard Shortcuts (?) Popover */}
        <div ref={shortcutsRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setResetConfirmOpen(false);
              setShortcutsOpen((v) => !v);
            }}
            aria-label="Keyboard shortcuts"
            aria-expanded={shortcutsOpen}
            title="Keyboard shortcuts (?)"
            className={`inline-flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] transition-colors shrink-0 ${
              shortcutsOpen
                ? 'bg-[var(--bg-hover)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          {shortcutsOpen && (
            <div
              role="dialog"
              aria-label="Keyboard shortcuts"
              data-testid="shortcuts-popover"
              className="absolute right-0 mt-1.5 w-80 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-lg z-40 overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)]">
                  Keyboard &amp; Canvas Shortcuts
                </span>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] px-3 py-1">
                {SHORTCUT_ITEMS.map((item) => (
                  <div
                    key={item.keys}
                    className="py-1.5 flex items-center justify-between gap-3 text-[11px]"
                  >
                    <span className="text-[var(--ink-secondary)] leading-snug">{item.desc}</span>
                    <kbd className="shrink-0 px-1.5 py-0.5 text-[10px] font-mono font-medium text-[var(--ink-primary)] bg-[var(--bg-inspector)] border border-[var(--border-control)] rounded-[3px]">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <span className="h-4 w-px bg-[var(--border-hairline)] mx-1.5" aria-hidden="true" />

        <button
          type="button"
          onClick={() => {
            setResetConfirmOpen(false);
            setShortcutsOpen(false);
            setDossierOpen(true);
          }}
          className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
        >
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sample Dossier</span>
        </button>
      </div>
    </>
  );

  return (
    <AppShell
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsCanvasDragActive(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsCanvasDragActive(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsCanvasDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleCanvasFileDrop(file);
      }}
      overlay={dropOverlay}
      header={headerContent}
      modal={<SampleDossierModal open={dossierOpen} onClose={() => setDossierOpen(false)} />}
    >
      {activeModule === 'xrd' && <XrdModule />}
      {activeModule === 'raman' && <RamanModule />}
      {activeModule === 'ftir' && <FtirModule />}
      {activeModule === 'tauc' && <TaucModule />}
      {activeModule === 'bet' && <BetModule />}
    </AppShell>
  );
};

export default function App() {
  return (
    <WorkspaceProvider>
      <ToastProvider>
        <FileImportProvider>
          <WorkbenchShell />
        </FileImportProvider>
      </ToastProvider>
    </WorkspaceProvider>
  );
}
