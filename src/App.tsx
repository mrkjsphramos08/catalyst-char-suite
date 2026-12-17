import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileText,
  HelpCircle,
  Pencil,
  RotateCcw,
  Search,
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
import {
  AppShell,
  CommandPalette,
  ResetConfirmDialog,
  ShortcutsDialog,
  type CommandPaletteItem,
} from './components/ui';
import { BET_PRESETS, TAUC_PRESETS, XRD_PRESETS } from './data/presets';
import { RAMAN_PRESETS } from './math/raman';
import { FTIR_PRESETS } from './math/ftir';
import { RADIATION_WAVELENGTHS, convertTwoThetaWavelength } from './math/xrd';
import { simulatePowderXrdFromCif } from './math/cifXrd';
import { isJcampText, parseJcampDx } from './math/jcamp';
import { isRruffText, parseRruffTxt } from './math/rruff';
import type { ModuleId } from './utils/workspace';
import { registerServiceWorker, subscribeNetworkStatus } from './utils/registerSw';
import { PwaInstallButton } from './components/ui/PwaInstallButton';

const MODULES: Array<{ id: ModuleId; label: string; shortLabel: string; keyNum: string }> = [
  { id: 'xrd', label: 'XRD', shortLabel: 'XRD', keyNum: '1' },
  { id: 'raman', label: 'Raman', shortLabel: 'Raman', keyNum: '2' },
  { id: 'ftir', label: 'FTIR', shortLabel: 'FTIR', keyNum: '3' },
  { id: 'tauc', label: 'UV-Vis / Tauc', shortLabel: 'UV-Vis', keyNum: '4' },
  { id: 'bet', label: 'BET', shortLabel: 'BET', keyNum: '5' },
];

const COD_REF_COLORS = ['#DC2626', '#0F766E', '#7C3AED'];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
  if (target.isContentEditable) return true;
  return false;
}

const WorkbenchShell: React.FC = () => {
  const [activeModule, setActiveModule] = useState<ModuleId>('xrd');
  const [pendingSubTab, setPendingSubTab] = useState<{
    moduleId: ModuleId;
    subTab: string;
    seq: number;
  } | null>(null);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isCanvasDragActive, setIsCanvasDragActive] = useState(false);

  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const moduleTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const {
    sampleMetadata,
    modules,
    saveLifecycle,
    saveErrorDetail,
    canUndo,
    canRedo,
    undo,
    redo,
    updateSampleMetadata,
    setXrdState,
    setRamanState,
    setFtirState,
    setTaucState,
    setBetState,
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

  // Register production PWA service worker & calm offline/online status toasts
  useEffect(() => {
    const cleanupSw = registerServiceWorker({
      onUpdateReady: (applyUpdate) => {
        showToast({
          message: 'New PhaseLab version available',
          detail: 'Reload when ready to apply update',
          actionLabel: 'Reload',
          onAction: applyUpdate,
          durationMs: 0,
        });
      },
    });

    const cleanupNet = subscribeNetworkStatus({
      onOffline: () => {
        showToast({
          message: 'Offline mode — all 5 analysis modules and local file parsers remain active',
          durationMs: 5000,
        });
      },
      onOnline: () => {
        showToast({
          message: 'Back online — COD and NIST search available',
          durationMs: 4000,
        });
      },
    });

    return () => {
      cleanupSw();
      cleanupNet();
    };
  }, [showToast]);

  const handleSaveSession = useCallback(() => {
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
  }, [exportSessionFile, showToast]);

  const handleUndo = useCallback(() => {
    if (undo()) {
      showToast({ message: 'Undid last change', durationMs: 2200 });
    }
  }, [undo, showToast]);

  const handleRedo = useCallback(() => {
    if (redo()) {
      showToast({ message: 'Redid change', durationMs: 2200 });
    }
  }, [redo, showToast]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, Cmd/Ctrl+Z/Shift+Z/Y, Cmd/Ctrl+S, 1-5, R, ?, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const modKey = e.metaKey || e.ctrlKey;
      const keyLower = e.key.toLowerCase();

      // Command Palette: Cmd/Ctrl + K works everywhere
      if (modKey && !e.altKey && keyLower === 'k') {
        e.preventDefault();
        setDossierOpen(false);
        setResetConfirmOpen(false);
        setShortcutsOpen(false);
        setPaletteOpen((v) => !v);
        return;
      }

      // Save session: Cmd/Ctrl + S
      if (modKey && !e.altKey && !e.shiftKey && keyLower === 's') {
        e.preventDefault();
        handleSaveSession();
        return;
      }

      // Global Undo / Redo when focus is NOT in an editable form field
      if (modKey && !e.altKey && !isEditableElement(e.target) && !isEditableElement(document.activeElement)) {
        if (keyLower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((keyLower === 'z' && e.shiftKey) || (e.ctrlKey && !e.metaKey && keyLower === 'y')) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) return;

      if (e.key === 'Escape') {
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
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

      if (dossierOpen || paletteOpen || resetConfirmOpen) return;

      if (e.key >= '1' && e.key <= '5') {
        const idx = Number(e.key) - 1;
        const targetMod = MODULES[idx];
        if (targetMod) {
          e.preventDefault();
          setPendingSubTab(null);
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
  }, [
    dossierOpen,
    paletteOpen,
    resetConfirmOpen,
    shortcutsOpen,
    handleSaveSession,
    handleUndo,
    handleRedo,
  ]);

  const startEditName = () => {
    setDraftName(sampleMetadata.sampleName);
    setIsEditingName(true);
  };

  const commitEditName = () => {
    const trimmed = draftName.trim();
    updateSampleMetadata({ sampleName: trimmed || 'Sample-01' });
    setIsEditingName(false);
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
    [importSessionJson, showToast],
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
      actionLabel: 'Undo',
      durationMs: 6500,
      onAction: () => {
        if (undo()) {
          showToast({ message: 'Restored previous workspace', durationMs: 2500 });
        }
      },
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
            const uploadedJcamp = {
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
            };
            const label =
              spec.title && spec.title !== 'Untitled JCAMP-DX Spectrum'
                ? spec.title
                : file.name.replace(/\.[^.]+$/, '');
            setFtirState((prev) => ({
              ...prev,
              datasets: [
                {
                  id: 'ftir-slot-1',
                  label,
                  presetId: null,
                  uploaded: uploadedJcamp,
                  inputMode: spec.yMode,
                  points: spec.points,
                },
                ...prev.datasets.slice(1),
              ],
              displayMode: spec.yMode,
              materialFamily: 'auto',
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
    ],
  );

  // Command Palette items (Modules, Built-in Presets across all 5 modules, and Actions)
  const commandItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];

    // Actions
    items.push(
      {
        id: 'act-dossier',
        category: 'Actions',
        title: 'Open Sample Dossier',
        subtitle: 'Unified 5-module characterization report, Markdown, CSV & PDF print',
        keywords: 'report summary export pdf print dossier',
        onSelect: () => setDossierOpen(true),
      },
      {
        id: 'act-undo',
        category: 'Actions',
        title: 'Undo Last Change',
        subtitle: canUndo ? 'Revert most recent parameter, window, preset, or reset' : 'Nothing to undo',
        shortcut: '⌘Z',
        disabled: !canUndo,
        onSelect: handleUndo,
      },
      {
        id: 'act-redo',
        category: 'Actions',
        title: 'Redo Change',
        subtitle: canRedo ? 'Reapply undone workspace change' : 'Nothing to redo',
        shortcut: '⇧⌘Z',
        disabled: !canRedo,
        onSelect: handleRedo,
      },
      {
        id: 'act-save',
        category: 'Actions',
        title: 'Save Workspace (.phaselab.json)',
        subtitle: `Export "${sampleMetadata.sampleName}" with all 5 modules and schemaVersion`,
        shortcut: '⌘S',
        onSelect: handleSaveSession,
      },
      {
        id: 'act-load',
        category: 'Actions',
        title: 'Load Workspace (.phaselab.json)',
        subtitle: 'Restore saved characterization session from file',
        onSelect: () => fileInputRef.current?.click(),
      },
      {
        id: 'act-reset-zoom',
        category: 'Actions',
        title: 'Reset Plot Zoom',
        subtitle: 'Restore full axis extent on active spectrum plot',
        shortcut: 'R',
        onSelect: () => window.dispatchEvent(new CustomEvent('phaselab:reset-zoom')),
      },
      {
        id: 'act-auto-edge',
        category: 'Actions',
        title: 'Auto-Detect Absorption Edge (UV-Vis / Tauc)',
        subtitle: 'Locate steepest linear Tauc edge and suggest Urbach window',
        keywords: 'tauc band gap eg absorption edge auto detect',
        onSelect: () => {
          setActiveModule('tauc');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('phaselab:auto-detect-edge'));
          }, 30);
        },
      },
      {
        id: 'act-auto-rouquerol',
        category: 'Actions',
        title: 'Auto-Find Rouquerol Window (BET)',
        subtitle: 'Optimize P/P₀ linear range for ISO-9277 4/4 criteria',
        keywords: 'bet rouquerol iso 9277 surface area auto find',
        onSelect: () => {
          setActiveModule('bet');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('phaselab:auto-rouquerol'));
          }, 30);
        },
      },
      {
        id: 'act-send-wh',
        category: 'Actions',
        title: 'Send All Detected Peaks to Williamson-Hall (XRD)',
        subtitle: 'Populate W-H table from detected XRD reflections',
        keywords: 'xrd williamson hall strain crystallite peaks',
        onSelect: () => {
          setActiveModule('xrd');
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('phaselab:send-all-wh'));
          }, 30);
        },
      },
      {
        id: 'act-shortcuts',
        category: 'Actions',
        title: 'Keyboard Shortcuts Reference',
        subtitle: 'View navigation, plot cursor, and editing shortcuts',
        shortcut: '?',
        onSelect: () => setShortcutsOpen(true),
      },
      {
        id: 'act-reset-workspace',
        category: 'Actions',
        title: 'Reset Workspace to Defaults',
        subtitle: 'Restore factory presets across all 5 modules (undoable)',
        onSelect: () => setResetConfirmOpen(true),
      },
    );

    // Module Switches
    MODULES.forEach((mod) => {
      items.push({
        id: `mod-${mod.id}`,
        category: 'Modules',
        title: `Switch to ${mod.label}`,
        subtitle: activeModule === mod.id ? 'Currently active module' : `Open ${mod.label} workspace`,
        shortcut: mod.keyNum,
        onSelect: () => {
          setPendingSubTab(null);
          setActiveModule(mod.id);
        },
      });
    });

    // Built-in Presets across all 5 modules
    XRD_PRESETS.forEach((p) => {
      items.push({
        id: `preset-xrd-${p.id}`,
        category: 'Presets',
        title: `XRD: ${p.name}`,
        subtitle: `Load XRD preset (${p.shortName})`,
        keywords: `xrd preset diffraction ${p.shortName} ${p.id}`,
        onSelect: () => {
          const activeRad = modules.xrd.convertWavelength
            ? modules.xrd.targetRad
            : modules.xrd.sourceRad;
          const activeLambda = RADIATION_WAVELENGTHS[activeRad].lambdaAngstrom;
          const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
          const lo =
            convertTwoThetaWavelength(p.defaultPeakWindow[0], cuLambda, activeLambda) ??
            p.defaultPeakWindow[0];
          const hi =
            convertTwoThetaWavelength(p.defaultPeakWindow[1], cuLambda, activeLambda) ??
            p.defaultPeakWindow[1];
          setXrdState((prev) => ({
            ...prev,
            datasets: [
              {
                id: 'slot-1',
                label: p.shortName,
                presetId: p.id,
                uploaded: null,
                points: p.points,
              },
              ...prev.datasets.slice(1),
            ],
            peakMin: Number(lo.toFixed(2)),
            peakMax: Number(hi.toFixed(2)),
            whPeaks: [],
            ratioPeakAId: null,
            ratioPeakBId: null,
            crystalSystem: p.id === 'licoo2' ? 'hexagonal' : 'cubic',
          }));
          setActiveModule('xrd');
          showToast({ message: `Loaded XRD preset: ${p.shortName}`, durationMs: 2200 });
        },
      });
    });

    RAMAN_PRESETS.forEach((p) => {
      items.push({
        id: `preset-raman-${p.id}`,
        category: 'Presets',
        title: `Raman: ${p.name}`,
        subtitle: `Load Raman preset (${p.shortName})`,
        keywords: `raman preset vibrational ${p.shortName} ${p.id}`,
        onSelect: () => {
          setRamanState((prev) => ({
            ...prev,
            datasets: [
              {
                id: 'raman-slot-1',
                label: p.shortName,
                presetId: p.id,
                uploaded: null,
                points: p.points,
              },
              ...prev.datasets.slice(1),
            ],
            winMin: p.defaultWindow[0],
            winMax: p.defaultWindow[1],
            deconvCount: p.id === 'rgo' || p.id === 'raman-licoo2' ? 2 : 1,
            bandAId: null,
            bandBId: null,
          }));
          setActiveModule('raman');
          showToast({ message: `Loaded Raman preset: ${p.shortName}`, durationMs: 2200 });
        },
      });
    });

    FTIR_PRESETS.forEach((p) => {
      items.push({
        id: `preset-ftir-${p.id}`,
        category: 'Presets',
        title: `FTIR: ${p.name}`,
        subtitle: `Load FTIR preset (${p.defaultMaterialFamily})`,
        keywords: `ftir infrared preset ${p.name} ${p.id}`,
        onSelect: () => {
          setFtirState((prev) => ({
            ...prev,
            datasets: [
              {
                id: 'ftir-slot-1',
                label: p.name,
                presetId: p.id,
                uploaded: null,
                inputMode: p.inputMode,
                points: p.points,
              },
              ...prev.datasets.slice(1),
            ],
            winMin: p.defaultWindow[0],
            winMax: p.defaultWindow[1],
            activeGroupIds: [...p.defaultActiveGroups],
            materialFamily: p.defaultMaterialFamily,
          }));
          setActiveModule('ftir');
          showToast({ message: `Loaded FTIR preset: ${p.name}`, durationMs: 2200 });
        },
      });
    });

    TAUC_PRESETS.forEach((p) => {
      items.push({
        id: `preset-tauc-${p.id}`,
        category: 'Presets',
        title: `UV-Vis / Tauc: ${p.name}`,
        subtitle: `Load optical preset (${p.shortName})`,
        keywords: `tauc uv vis optical band gap preset ${p.shortName} ${p.id}`,
        onSelect: () => {
          setTaucState((prev) => ({
            ...prev,
            presetId: p.id,
            uploaded: null,
            inputMode: p.inputMode,
            transition: p.defaultTransition,
            hvMin: p.defaultWindowEv[0],
            hvMax: p.defaultWindowEv[1],
            baseMin: p.defaultBaselineWindowEv[0],
            baseMax: p.defaultBaselineWindowEv[1],
            urbachMin: p.defaultUrbachWindowEv[0],
            urbachMax: p.defaultUrbachWindowEv[1],
          }));
          setActiveModule('tauc');
          showToast({ message: `Loaded UV-Vis preset: ${p.shortName}`, durationMs: 2200 });
        },
      });
    });

    BET_PRESETS.forEach((p) => {
      items.push({
        id: `preset-bet-${p.id}`,
        category: 'Presets',
        title: `BET: ${p.name}`,
        subtitle: `Load N₂ isotherm preset (${p.shortName})`,
        keywords: `bet isotherm physisorption pore preset ${p.shortName} ${p.id}`,
        onSelect: () => {
          setBetState((prev) => ({
            ...prev,
            presetId: p.id,
            uploadedPrimary: null,
            uploadedDesOverride: null,
            pMin: p.defaultRange[0],
            pMax: p.defaultRange[1],
            tMin: p.defaultTPlotRange[0],
            tMax: p.defaultTPlotRange[1],
          }));
          setActiveModule('bet');
          showToast({ message: `Loaded BET preset: ${p.shortName}`, durationMs: 2200 });
        },
      });
    });

    return items;
  }, [
    activeModule,
    canUndo,
    canRedo,
    handleUndo,
    handleRedo,
    handleSaveSession,
    sampleMetadata.sampleName,
    modules.xrd.convertWavelength,
    modules.xrd.targetRad,
    modules.xrd.sourceRad,
    setXrdState,
    setRamanState,
    setFtirState,
    setTaucState,
    setBetState,
    showToast,
  ]);

  const lifecycleMeta = useMemo(() => {
    switch (saveLifecycle) {
      case 'saving':
        return {
          label: 'Saving…',
          dotColor: 'var(--ink-muted)',
          textClass: 'text-[var(--ink-muted)]',
          title: 'Auto-saving workspace changes to browser storage',
        };
      case 'unsaved':
        return {
          label: 'Unsaved changes',
          dotColor: 'var(--status-warn)',
          textClass: 'text-[var(--status-warn)]',
          title: saveErrorDetail ?? 'Pending persistence or browser storage unavailable',
        };
      case 'settings-only':
        return {
          label: 'Settings saved (data too large)',
          dotColor: 'var(--status-warn)',
          textClass: 'text-[var(--status-warn)]',
          title:
            saveErrorDetail ??
            'Storage quota exceeded for raw data arrays; settings and KPIs were saved.',
        };
      case 'error':
        return {
          label: 'Save error',
          dotColor: 'var(--status-error)',
          textClass: 'text-[var(--status-error)]',
          title: saveErrorDetail ?? 'Failed to save workspace to localStorage',
        };
      case 'saved':
      default:
        return {
          label: 'Saved',
          dotColor: 'var(--status-pass)',
          textClass: 'text-[var(--ink-muted)]',
          title: 'Workspace saved to browser storage',
        };
    }
  }, [saveLifecycle, saveErrorDetail]);

  const handleModuleTabKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const currentIdx = Math.max(
      0,
      MODULES.findIndex((m) => m.id === activeModule),
    );
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % MODULES.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + MODULES.length) % MODULES.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = MODULES.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      setPendingSubTab(null);
      setActiveModule(MODULES[nextIdx].id);
      moduleTabRefs.current[nextIdx]?.focus();
    }
  };

  const dropOverlay = isCanvasDragActive ? (
    <div
      data-testid="canvas-drop-overlay"
      className="fixed inset-0 z-50 pointer-events-none bg-[var(--bg-canvas)]/90 backdrop-blur-[1px] flex items-center justify-center p-6"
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
      {/* Left: Brand Title / Inline-Editable Sample Name + Autosave Lifecycle Status */}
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
            className="group inline-flex items-center gap-1.5 min-h-[28px] max-w-[140px] sm:max-w-[175px] px-1.5 py-0.5 text-xs font-mono font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
          >
            <span className="truncate">{sampleMetadata.sampleName}</span>
            <Pencil
              className="w-3 h-3 text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)] shrink-0"
              aria-hidden="true"
            />
          </button>
        )}

        <span
          data-testid="storage-status"
          data-lifecycle={saveLifecycle}
          title={lifecycleMeta.title}
          aria-live="polite"
          className={`hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono ml-1 whitespace-nowrap ${lifecycleMeta.textClass}`}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: lifecycleMeta.dotColor }}
            aria-hidden="true"
          />
          <span className="truncate max-w-[190px]">{lifecycleMeta.label}</span>
        </span>
      </div>

      {/* Center: Full-Height Module Tabs with Sharp 2px Active Indicator & Roving Arrow Keys */}
      <nav
        role="tablist"
        aria-label="Characterization Modules"
        onKeyDown={handleModuleTabKeyDown}
        className="flex items-center h-full gap-1 sm:gap-2 overflow-x-auto"
      >
        {MODULES.map((mod, idx) => {
          const isActive = activeModule === mod.id;
          return (
            <button
              key={mod.id}
              ref={(el) => {
                moduleTabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              title={`${mod.label} (Shortcut: ${mod.keyNum})`}
              onClick={() => {
                setPendingSubTab(null);
                setActiveModule(mod.id);
              }}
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

      {/* Right: Command Palette + Ghost Buttons + ? Shortcuts + Divider + Primary CTA Sample Dossier */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="Open Command Palette ⌘K"
          title="Command Palette (Cmd/Ctrl+K)"
          data-testid="command-palette-trigger"
          className="inline-flex items-center gap-1.5 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0 mr-1"
        >
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <kbd className="hidden lg:inline font-mono text-[11px] text-[var(--ink-muted)]">⌘K</kbd>
        </button>

        <PwaInstallButton />

        <button
          type="button"
          onClick={handleSaveSession}
          title="Save workspace session (.phaselab.json · Cmd/Ctrl+S)"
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

        <button
          type="button"
          onClick={() => {
            setShortcutsOpen(false);
            setPaletteOpen(false);
            setResetConfirmOpen(true);
          }}
          data-testid="header-reset-btn"
          title="Reset all 5 modules to default presets"
          className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--status-error)] hover:bg-[var(--status-error-bg)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden lg:inline">Reset</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setResetConfirmOpen(false);
            setPaletteOpen(false);
            setShortcutsOpen(true);
          }}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
          data-testid="shortcuts-trigger-btn"
          className={`inline-flex items-center justify-center w-7 h-7 rounded-[var(--radius-control)] transition-colors shrink-0 ${
            shortcutsOpen
              ? 'bg-[var(--bg-hover)] text-[var(--ink-primary)]'
              : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <span className="h-4 w-px bg-[var(--border-hairline)] mx-1.5" aria-hidden="true" />

        <button
          type="button"
          onClick={() => {
            setResetConfirmOpen(false);
            setShortcutsOpen(false);
            setPaletteOpen(false);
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
      modal={
        <>
          <SampleDossierModal
            open={dossierOpen}
            onClose={() => setDossierOpen(false)}
            onNavigate={(target) => {
              setDossierOpen(false);
              setActiveModule(target.tab);
              if (target.subTab) {
                setPendingSubTab((prev) => ({
                  moduleId: target.tab,
                  subTab: target.subTab!,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              } else {
                setPendingSubTab(null);
              }
            }}
          />
          <CommandPalette
            isOpen={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            items={commandItems}
          />
          <ShortcutsDialog
            isOpen={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />
          <ResetConfirmDialog
            isOpen={resetConfirmOpen}
            sampleName={sampleMetadata.sampleName}
            onCancel={() => setResetConfirmOpen(false)}
            onConfirm={handleConfirmReset}
          />
        </>
      }
    >
      {activeModule === 'xrd' && <XrdModule requestedSubTab={pendingSubTab} />}
      {activeModule === 'raman' && <RamanModule requestedSubTab={pendingSubTab} />}
      {activeModule === 'ftir' && <FtirModule requestedSubTab={pendingSubTab} />}
      {activeModule === 'tauc' && <TaucModule requestedSubTab={pendingSubTab} />}
      {activeModule === 'bet' && <BetModule requestedSubTab={pendingSubTab} />}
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
