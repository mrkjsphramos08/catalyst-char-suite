import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  loadCustomRruffLibrary,
  saveCustomRruffLibrary,
  type RruffReferencePhase,
} from '../data/rruffLibrary';
import {
  deriveBetResults,
  deriveFtirResults,
  deriveRamanResults,
  deriveTaucResults,
  deriveXrdResults,
  type DerivedWorkspaceResults,
} from '../utils/derivedResults';
import { verifyWorkspaceIntegrity, type IntegrityReport } from '../utils/integrityCheck';
import {
  WORKSPACE_STORAGE_KEY,
  createDefaultModulesState,
  createDefaultSampleMetadata,
  loadWorkspaceFromStorage,
  parseWorkspaceJson,
  sanitizeSampleFilename,
  saveWorkspaceToStorage,
  serializeWorkspaceToJson,
  type AllModuleFigureStyles,
  type BetWorkspaceState,
  type FtirWorkspaceState,
  type ModuleFigureStyle,
  type ModuleId,
  type RamanWorkspaceState,
  type SampleMetadata,
  type SaveLifecycleState,
  type StorageSaveStatus,
  type TaucWorkspaceState,
  type WorkspaceKpis,
  type WorkspaceModulesState,
  type XrdWorkspaceState,
} from '../utils/workspace';
import {
  autoLabelAllPanels,
  createDefaultAllFigureStyles,
  syncStyleToAllModules,
} from '../utils/figureStyle';
import {
  canRedoWorkspace,
  canUndoWorkspace,
  createWorkspaceHistory,
  pushWorkspaceHistory,
  redoWorkspaceHistory,
  undoWorkspaceHistory,
  type WorkspaceHistoryState,
} from '../utils/workspaceHistory';

declare global {
  interface Window {
    __phaselabVerify?: () => IntegrityReport;
  }
}

type StateUpdater<T> = T | ((prev: T) => T);

export interface WorkspaceSnapshot {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
}

interface WorkspaceContextValue {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  derived: DerivedWorkspaceResults;
  kpis: WorkspaceKpis;
  customRamanLibrary: RruffReferencePhase[];
  saveCustomRamanPhase: (phase: RruffReferencePhase) => void;
  deleteCustomRamanPhase: (id: string) => void;
  storageStatus: StorageSaveStatus;
  saveLifecycle: SaveLifecycleState;
  saveErrorDetail: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  undo: () => boolean;
  redo: () => boolean;
  updateSampleMetadata: (patch: Partial<SampleMetadata>) => void;
  setXrdState: (updater: StateUpdater<XrdWorkspaceState>) => void;
  setRamanState: (updater: StateUpdater<RamanWorkspaceState>) => void;
  setFtirState: (updater: StateUpdater<FtirWorkspaceState>) => void;
  setTaucState: (updater: StateUpdater<TaucWorkspaceState>) => void;
  setBetState: (updater: StateUpdater<BetWorkspaceState>) => void;
  figureStyles: AllModuleFigureStyles;
  syncFigureStyleGlobally: boolean;
  setSyncFigureStyleGlobally: (enabled: boolean) => void;
  setModuleFigureStyle: (
    moduleId: ModuleId,
    updater: StateUpdater<ModuleFigureStyle>
  ) => void;
  syncFigureStyleAcrossAllTabs: (sourceModuleId: ModuleId) => void;
  autoLabelFigurePanels: (format?: 'paren' | 'nature') => void;
  exportSessionFile: () => { filename: string; json: string };
  importSessionJson: (rawText: string) => { ok: true; sampleName: string } | { ok: false; error: string };
  resetWorkspace: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function resolveInitialWorkspace(): {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  restored: boolean;
} {
  const restored = loadWorkspaceFromStorage();
  if (restored) {
    return {
      sampleMetadata: restored.sampleMetadata,
      modules: restored.modules,
      restored: true,
    };
  }
  return {
    sampleMetadata: createDefaultSampleMetadata(),
    modules: createDefaultModulesState(),
    restored: false,
  };
}

function deriveChangeCoalesceMeta<T extends object>(
  moduleKey: string,
  prev: T,
  next: T,
): { groupKey: string | null; coalesceMs: number } {
  const prevRec = prev as Record<string, unknown>;
  const nextRec = next as Record<string, unknown>;
  const changedKeys: string[] = [];
  for (const key of Object.keys(nextRec)) {
    if (!Object.is(prevRec[key], nextRec[key])) {
      changedKeys.push(key);
    }
  }
  if (changedKeys.length === 0) {
    return { groupKey: null, coalesceMs: 0 };
  }
  // Discrete dataset/preset/upload changes always record a distinct undo entry
  if (
    changedKeys.some(
      (k) =>
        k === 'datasets' ||
        k === 'presetId' ||
        k === 'uploaded' ||
        k === 'uploadedPrimary' ||
        k === 'uploadedDesOverride' ||
        k === 'comparisons' ||
        k === 'whPeaks' ||
        k === 'loadedRefPhases' ||
        k === 'loadedRefs',
    )
  ) {
    return { groupKey: null, coalesceMs: 0 };
  }
  changedKeys.sort();
  return {
    groupKey: `${moduleKey}:${changedKeys.join(',')}`,
    coalesceMs: 350,
  };
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialRef = useRef<ReturnType<typeof resolveInitialWorkspace> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialWorkspace();
  }

  const [history, setHistory] = useState<WorkspaceHistoryState<WorkspaceSnapshot>>(() =>
    createWorkspaceHistory({
      sampleMetadata: initialRef.current!.sampleMetadata,
      modules: initialRef.current!.modules,
    }),
  );

  const sampleMetadata = history.present.sampleMetadata;
  const modules = history.present.modules;

  const [customRamanLibrary, setCustomRamanLibrary] = useState<RruffReferencePhase[]>(() =>
    loadCustomRruffLibrary(),
  );
  const [storageStatus, setStorageStatus] = useState<StorageSaveStatus>(
    initialRef.current.restored ? 'full' : 'idle',
  );
  const [saveLifecycle, setSaveLifecycle] = useState<SaveLifecycleState>(
    initialRef.current.restored ? 'saved' : 'saved',
  );
  const [saveErrorDetail, setSaveErrorDetail] = useState<string | null>(null);

  // Per-module memoized derivations — editing one module never recomputes the other four.
  const derivedXrd = useMemo(() => deriveXrdResults(modules.xrd), [modules.xrd]);
  const derivedRaman = useMemo(
    () => deriveRamanResults(modules.raman, customRamanLibrary),
    [modules.raman, customRamanLibrary],
  );
  const derivedFtir = useMemo(() => deriveFtirResults(modules.ftir), [modules.ftir]);
  const derivedTauc = useMemo(() => deriveTaucResults(modules.tauc), [modules.tauc]);
  const derivedBet = useMemo(() => deriveBetResults(modules.bet), [modules.bet]);

  const kpis = useMemo<WorkspaceKpis>(
    () => ({
      xrd: derivedXrd.kpis,
      raman: derivedRaman.kpis,
      ftir: derivedFtir.kpis,
      tauc: derivedTauc.kpis,
      bet: derivedBet.kpis,
    }),
    [derivedXrd.kpis, derivedRaman.kpis, derivedFtir.kpis, derivedTauc.kpis, derivedBet.kpis],
  );

  const derived = useMemo<DerivedWorkspaceResults>(
    () => ({
      xrd: derivedXrd,
      raman: derivedRaman,
      ftir: derivedFtir,
      tauc: derivedTauc,
      bet: derivedBet,
      kpis,
    }),
    [derivedXrd, derivedRaman, derivedFtir, derivedTauc, derivedBet, kpis],
  );

  // Runtime console / QA verification hook (zero visible UI)
  const modulesRef = useRef(modules);
  modulesRef.current = modules;
  const customRamanLibraryRef = useRef(customRamanLibrary);
  customRamanLibraryRef.current = customRamanLibrary;
  const historyRef = useRef(history);
  historyRef.current = history;

  useEffect(() => {
    window.__phaselabVerify = () =>
      verifyWorkspaceIntegrity(modulesRef.current, customRamanLibraryRef.current);
    return () => {
      delete window.__phaselabVerify;
    };
  }, []);

  // Debounced (800 ms) auto-save to localStorage under phaselab_workspace_v1
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      if (initialRef.current?.restored) {
        setSaveLifecycle('saved');
        return;
      }
    }

    setSaveLifecycle('saving');
    setSaveErrorDetail(null);

    const timer = window.setTimeout(() => {
      const status = saveWorkspaceToStorage({ sampleMetadata, modules, kpis });
      setStorageStatus(status);
      if (status === 'full') {
        setSaveLifecycle('saved');
        setSaveErrorDetail(null);
      } else if (status === 'settings-only') {
        setSaveLifecycle('settings-only');
        setSaveErrorDetail(
          'Browser storage quota exceeded for raw uploaded arrays. Settings, fit windows, and KPIs were saved.',
        );
      } else if (status === 'error') {
        setSaveLifecycle('error');
        setSaveErrorDetail(
          'Could not persist workspace to localStorage. Export .phaselab.json to keep a local copy.',
        );
      } else {
        setSaveLifecycle('unsaved');
        setSaveErrorDetail('Browser localStorage is disabled or unavailable.');
      }
    }, 800);

    return () => window.clearTimeout(timer);
  }, [sampleMetadata, modules, kpis]);

  const updateSampleMetadata = useCallback((patch: Partial<SampleMetadata>) => {
    setHistory((prev) => {
      const nextMeta = { ...prev.present.sampleMetadata, ...patch };
      const changed = Object.keys(patch).some(
        (k) =>
          !Object.is(
            prev.present.sampleMetadata[k as keyof SampleMetadata],
            nextMeta[k as keyof SampleMetadata],
          ),
      );
      if (!changed) return prev;
      return pushWorkspaceHistory(
        prev,
        { sampleMetadata: nextMeta, modules: prev.present.modules },
        { groupKey: `meta:${Object.keys(patch).sort().join(',')}`, coalesceMs: 450 },
      );
    });
  }, []);

  const setXrdState = useCallback((updater: StateUpdater<XrdWorkspaceState>) => {
    setHistory((prev) => {
      const prevXrd = prev.present.modules.xrd;
      const nextXrd = typeof updater === 'function' ? updater(prevXrd) : updater;
      if (Object.is(prevXrd, nextXrd)) return prev;
      const meta = deriveChangeCoalesceMeta('xrd', prevXrd, nextXrd);
      const prevStyles = prev.present.modules.figureStyles ?? createDefaultAllFigureStyles();
      const nextStyles = Object.is(prevXrd.figureStyle, nextXrd.figureStyle)
        ? prevStyles
        : prev.present.modules.syncFigureStyleGlobally
        ? syncStyleToAllModules(nextXrd.figureStyle, {
            ...prevStyles,
            xrd: nextXrd.figureStyle,
          })
        : { ...prevStyles, xrd: nextXrd.figureStyle };
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: {
            ...prev.present.modules,
            xrd: { ...nextXrd, figureStyle: nextStyles.xrd },
            figureStyles: nextStyles,
          },
        },
        meta,
      );
    });
  }, []);

  const setRamanState = useCallback((updater: StateUpdater<RamanWorkspaceState>) => {
    setHistory((prev) => {
      const prevRaman = prev.present.modules.raman;
      const nextRaman = typeof updater === 'function' ? updater(prevRaman) : updater;
      if (Object.is(prevRaman, nextRaman)) return prev;
      const meta = deriveChangeCoalesceMeta('raman', prevRaman, nextRaman);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: { ...prev.present.modules, raman: nextRaman },
        },
        meta,
      );
    });
  }, []);

  const setFtirState = useCallback((updater: StateUpdater<FtirWorkspaceState>) => {
    setHistory((prev) => {
      const prevFtir = prev.present.modules.ftir;
      const nextFtir = typeof updater === 'function' ? updater(prevFtir) : updater;
      if (Object.is(prevFtir, nextFtir)) return prev;
      const meta = deriveChangeCoalesceMeta('ftir', prevFtir, nextFtir);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: { ...prev.present.modules, ftir: nextFtir },
        },
        meta,
      );
    });
  }, []);

  const setTaucState = useCallback((updater: StateUpdater<TaucWorkspaceState>) => {
    setHistory((prev) => {
      const prevTauc = prev.present.modules.tauc;
      const nextTauc = typeof updater === 'function' ? updater(prevTauc) : updater;
      if (Object.is(prevTauc, nextTauc)) return prev;
      const meta = deriveChangeCoalesceMeta('tauc', prevTauc, nextTauc);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: { ...prev.present.modules, tauc: nextTauc },
        },
        meta,
      );
    });
  }, []);

  const setBetState = useCallback((updater: StateUpdater<BetWorkspaceState>) => {
    setHistory((prev) => {
      const prevBet = prev.present.modules.bet;
      const nextBet = typeof updater === 'function' ? updater(prevBet) : updater;
      if (Object.is(prevBet, nextBet)) return prev;
      const meta = deriveChangeCoalesceMeta('bet', prevBet, nextBet);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: { ...prev.present.modules, bet: nextBet },
        },
        meta,
      );
    });
  }, []);

  const setSyncFigureStyleGlobally = useCallback((enabled: boolean) => {
    setHistory((prev) => {
      if (prev.present.modules.syncFigureStyleGlobally === enabled) return prev;
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: {
            ...prev.present.modules,
            syncFigureStyleGlobally: enabled,
          },
        },
        { groupKey: 'figureStyle:syncToggle', coalesceMs: 250 },
      );
    });
  }, []);

  const setModuleFigureStyle = useCallback(
    (moduleId: ModuleId, updater: StateUpdater<ModuleFigureStyle>) => {
      setHistory((prev) => {
        const prevStyles = prev.present.modules.figureStyles ?? createDefaultAllFigureStyles();
        const prevModStyle = prevStyles[moduleId];
        const nextModStyle =
          typeof updater === 'function' ? updater(prevModStyle) : updater;
        if (Object.is(prevModStyle, nextModStyle)) return prev;

        const nextStyles = prev.present.modules.syncFigureStyleGlobally
          ? syncStyleToAllModules(nextModStyle, {
              ...prevStyles,
              [moduleId]: nextModStyle,
            })
          : {
              ...prevStyles,
              [moduleId]: nextModStyle,
            };

        return pushWorkspaceHistory(
          prev,
          {
            sampleMetadata: prev.present.sampleMetadata,
            modules: {
              ...prev.present.modules,
              xrd: Object.is(prev.present.modules.xrd.figureStyle, nextStyles.xrd)
                ? prev.present.modules.xrd
                : { ...prev.present.modules.xrd, figureStyle: nextStyles.xrd },
              figureStyles: nextStyles,
            },
          },
          { groupKey: `figureStyle:${moduleId}`, coalesceMs: 300 },
        );
      });
    },
    [],
  );

  const syncFigureStyleAcrossAllTabs = useCallback((sourceModuleId: ModuleId) => {
    setHistory((prev) => {
      const prevStyles = prev.present.modules.figureStyles ?? createDefaultAllFigureStyles();
      const source = prevStyles[sourceModuleId];
      const nextStyles = syncStyleToAllModules(source, prevStyles);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: {
            ...prev.present.modules,
            xrd: { ...prev.present.modules.xrd, figureStyle: nextStyles.xrd },
            figureStyles: nextStyles,
          },
        },
        { coalesceMs: 0 },
      );
    });
  }, []);

  const autoLabelFigurePanels = useCallback((format?: 'paren' | 'nature') => {
    setHistory((prev) => {
      const prevStyles = prev.present.modules.figureStyles ?? createDefaultAllFigureStyles();
      const nextStyles = autoLabelAllPanels(prevStyles, format);
      return pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: prev.present.sampleMetadata,
          modules: {
            ...prev.present.modules,
            xrd: { ...prev.present.modules.xrd, figureStyle: nextStyles.xrd },
            figureStyles: nextStyles,
          },
        },
        { coalesceMs: 0 },
      );
    });
  }, []);

  const undo = useCallback((): boolean => {
    if (!canUndoWorkspace(historyRef.current)) return false;
    setHistory((prev) => undoWorkspaceHistory(prev));
    return true;
  }, []);

  const redo = useCallback((): boolean => {
    if (!canRedoWorkspace(historyRef.current)) return false;
    setHistory((prev) => redoWorkspaceHistory(prev));
    return true;
  }, []);

  const saveCustomRamanPhase = useCallback((phase: RruffReferencePhase) => {
    setCustomRamanLibrary((prev) => {
      const next = [phase, ...prev.filter((p) => p.id !== phase.id)];
      saveCustomRruffLibrary(next);
      return next;
    });
  }, []);

  const deleteCustomRamanPhase = useCallback((id: string) => {
    setCustomRamanLibrary((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveCustomRruffLibrary(next);
      return next;
    });
  }, []);

  const exportSessionFile = useCallback(() => {
    const json = serializeWorkspaceToJson({ sampleMetadata, modules, kpis });
    const filename = `${sanitizeSampleFilename(sampleMetadata.sampleName)}.phaselab.json`;
    return { filename, json };
  }, [sampleMetadata, modules, kpis]);

  const importSessionJson = useCallback(
    (rawText: string): { ok: true; sampleName: string } | { ok: false; error: string } => {
      const parsed = parseWorkspaceJson(rawText);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      const { session } = parsed;
      setHistory((prev) =>
        pushWorkspaceHistory(
          prev,
          {
            sampleMetadata: session.sampleMetadata,
            modules: session.modules,
          },
          { coalesceMs: 0 },
        ),
      );
      return { ok: true, sampleName: session.sampleMetadata.sampleName };
    },
    [],
  );

  const resetWorkspace = useCallback(() => {
    const freshMeta = createDefaultSampleMetadata();
    const freshModules = createDefaultModulesState();
    const freshKpis: WorkspaceKpis = {
      xrd: deriveXrdResults(freshModules.xrd).kpis,
      raman: deriveRamanResults(freshModules.raman, customRamanLibraryRef.current).kpis,
      ftir: deriveFtirResults(freshModules.ftir).kpis,
      tauc: deriveTaucResults(freshModules.tauc).kpis,
      bet: deriveBetResults(freshModules.bet).kpis,
    };
    // Push prior workspace snapshot onto Undo stack before resetting so Reset is undoable
    setHistory((prev) =>
      pushWorkspaceHistory(
        prev,
        {
          sampleMetadata: freshMeta,
          modules: freshModules,
        },
        { coalesceMs: 0 },
      ),
    );
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    const status = saveWorkspaceToStorage({
      sampleMetadata: freshMeta,
      modules: freshModules,
      kpis: freshKpis,
    });
    setStorageStatus(status);
    setSaveLifecycle(
      status === 'full'
        ? 'saved'
        : status === 'settings-only'
          ? 'settings-only'
          : status === 'error'
            ? 'error'
            : 'unsaved',
    );
  }, []);

  const canUndo = canUndoWorkspace(history);
  const canRedo = canRedoWorkspace(history);

  const figureStyles = modules.figureStyles ?? createDefaultAllFigureStyles();
  const syncFigureStyleGlobally = Boolean(modules.syncFigureStyleGlobally);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      sampleMetadata,
      modules,
      derived,
      kpis,
      customRamanLibrary,
      saveCustomRamanPhase,
      deleteCustomRamanPhase,
      storageStatus,
      saveLifecycle,
      saveErrorDetail,
      canUndo,
      canRedo,
      undoCount: history.past.length,
      redoCount: history.future.length,
      undo,
      redo,
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
      figureStyles,
      syncFigureStyleGlobally,
      setSyncFigureStyleGlobally,
      setModuleFigureStyle,
      syncFigureStyleAcrossAllTabs,
      autoLabelFigurePanels,
      exportSessionFile,
      importSessionJson,
      resetWorkspace,
    }),
    [
      sampleMetadata,
      modules,
      derived,
      kpis,
      customRamanLibrary,
      saveCustomRamanPhase,
      deleteCustomRamanPhase,
      storageStatus,
      saveLifecycle,
      saveErrorDetail,
      canUndo,
      canRedo,
      history.past.length,
      history.future.length,
      undo,
      redo,
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
      figureStyles,
      syncFigureStyleGlobally,
      setSyncFigureStyleGlobally,
      setModuleFigureStyle,
      syncFigureStyleAcrossAllTabs,
      autoLabelFigurePanels,
      exportSessionFile,
      importSessionJson,
      resetWorkspace,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}

