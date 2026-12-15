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
  type BetWorkspaceState,
  type FtirWorkspaceState,
  type RamanWorkspaceState,
  type SampleMetadata,
  type StorageSaveStatus,
  type TaucWorkspaceState,
  type WorkspaceKpis,
  type WorkspaceModulesState,
  type XrdWorkspaceState,
} from '../utils/workspace';

declare global {
  interface Window {
    __phaselabVerify?: () => IntegrityReport;
  }
}

type StateUpdater<T> = T | ((prev: T) => T);

interface WorkspaceContextValue {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  derived: DerivedWorkspaceResults;
  kpis: WorkspaceKpis;
  customRamanLibrary: RruffReferencePhase[];
  saveCustomRamanPhase: (phase: RruffReferencePhase) => void;
  deleteCustomRamanPhase: (id: string) => void;
  storageStatus: StorageSaveStatus;
  updateSampleMetadata: (patch: Partial<SampleMetadata>) => void;
  setXrdState: (updater: StateUpdater<XrdWorkspaceState>) => void;
  setRamanState: (updater: StateUpdater<RamanWorkspaceState>) => void;
  setFtirState: (updater: StateUpdater<FtirWorkspaceState>) => void;
  setTaucState: (updater: StateUpdater<TaucWorkspaceState>) => void;
  setBetState: (updater: StateUpdater<BetWorkspaceState>) => void;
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

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialRef = useRef<ReturnType<typeof resolveInitialWorkspace> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialWorkspace();
  }

  const [sampleMetadata, setSampleMetadata] = useState<SampleMetadata>(
    initialRef.current.sampleMetadata
  );
  const [modules, setModules] = useState<WorkspaceModulesState>(initialRef.current.modules);
  const [customRamanLibrary, setCustomRamanLibrary] = useState<RruffReferencePhase[]>(() =>
    loadCustomRruffLibrary()
  );
  const [storageStatus, setStorageStatus] = useState<StorageSaveStatus>(
    initialRef.current.restored ? 'full' : 'idle'
  );

  // Per-module memoized derivations — editing one module never recomputes the other four.
  const derivedXrd = useMemo(() => deriveXrdResults(modules.xrd), [modules.xrd]);
  const derivedRaman = useMemo(
    () => deriveRamanResults(modules.raman, customRamanLibrary),
    [modules.raman, customRamanLibrary]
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
    [derivedXrd.kpis, derivedRaman.kpis, derivedFtir.kpis, derivedTauc.kpis, derivedBet.kpis]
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
    [derivedXrd, derivedRaman, derivedFtir, derivedTauc, derivedBet, kpis]
  );

  // Runtime console / QA verification hook (zero visible UI)
  const modulesRef = useRef(modules);
  modulesRef.current = modules;
  const customRamanLibraryRef = useRef(customRamanLibrary);
  customRamanLibraryRef.current = customRamanLibrary;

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
      if (initialRef.current?.restored) return;
    }

    const timer = window.setTimeout(() => {
      const status = saveWorkspaceToStorage({ sampleMetadata, modules, kpis });
      setStorageStatus(status);
    }, 800);

    return () => window.clearTimeout(timer);
  }, [sampleMetadata, modules, kpis]);

  const updateSampleMetadata = useCallback((patch: Partial<SampleMetadata>) => {
    setSampleMetadata((prev) => ({ ...prev, ...patch }));
  }, []);

  const setXrdState = useCallback((updater: StateUpdater<XrdWorkspaceState>) => {
    setModules((prev) => ({
      ...prev,
      xrd: typeof updater === 'function' ? updater(prev.xrd) : updater,
    }));
  }, []);

  const setRamanState = useCallback((updater: StateUpdater<RamanWorkspaceState>) => {
    setModules((prev) => ({
      ...prev,
      raman: typeof updater === 'function' ? updater(prev.raman) : updater,
    }));
  }, []);

  const setFtirState = useCallback((updater: StateUpdater<FtirWorkspaceState>) => {
    setModules((prev) => ({
      ...prev,
      ftir: typeof updater === 'function' ? updater(prev.ftir) : updater,
    }));
  }, []);

  const setTaucState = useCallback((updater: StateUpdater<TaucWorkspaceState>) => {
    setModules((prev) => ({
      ...prev,
      tauc: typeof updater === 'function' ? updater(prev.tauc) : updater,
    }));
  }, []);

  const setBetState = useCallback((updater: StateUpdater<BetWorkspaceState>) => {
    setModules((prev) => ({
      ...prev,
      bet: typeof updater === 'function' ? updater(prev.bet) : updater,
    }));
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
      setSampleMetadata(session.sampleMetadata);
      setModules(session.modules);
      return { ok: true, sampleName: session.sampleMetadata.sampleName };
    },
    []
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
    setSampleMetadata(freshMeta);
    setModules(freshModules);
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
  }, []);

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
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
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
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
      exportSessionFile,
      importSessionJson,
      resetWorkspace,
    ]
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
