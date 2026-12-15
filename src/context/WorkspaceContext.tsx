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
  WORKSPACE_STORAGE_KEY,
  computeAllWorkspaceKpis,
  createDefaultModulesState,
  createDefaultSampleMetadata,
  loadWorkspaceFromStorage,
  parseWorkspaceJson,
  sanitizeSampleFilename,
  saveWorkspaceToStorage,
  serializeWorkspaceToJson,
  type BetKpis,
  type BetWorkspaceState,
  type FtirKpis,
  type FtirWorkspaceState,
  type RamanKpis,
  type RamanWorkspaceState,
  type SampleMetadata,
  type StorageSaveStatus,
  type TaucKpis,
  type TaucWorkspaceState,
  type WorkspaceKpis,
  type WorkspaceModulesState,
  type XrdKpis,
  type XrdWorkspaceState,
} from '../utils/workspace';

type StateUpdater<T> = T | ((prev: T) => T);

interface WorkspaceContextValue {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  kpis: WorkspaceKpis;
  storageStatus: StorageSaveStatus;
  updateSampleMetadata: (patch: Partial<SampleMetadata>) => void;
  setXrdState: (updater: StateUpdater<XrdWorkspaceState>) => void;
  setRamanState: (updater: StateUpdater<RamanWorkspaceState>) => void;
  setFtirState: (updater: StateUpdater<FtirWorkspaceState>) => void;
  setTaucState: (updater: StateUpdater<TaucWorkspaceState>) => void;
  setBetState: (updater: StateUpdater<BetWorkspaceState>) => void;
  publishXrdKpis: (kpi: XrdKpis) => void;
  publishRamanKpis: (kpi: RamanKpis) => void;
  publishFtirKpis: (kpi: FtirKpis) => void;
  publishTaucKpis: (kpi: TaucKpis) => void;
  publishBetKpis: (kpi: BetKpis) => void;
  exportSessionFile: () => { filename: string; json: string };
  importSessionJson: (rawText: string) => { ok: true; sampleName: string } | { ok: false; error: string };
  resetWorkspace: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function resolveInitialWorkspace(): {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  kpis: WorkspaceKpis;
  restored: boolean;
} {
  const restored = loadWorkspaceFromStorage();
  if (restored) {
    return { ...restored, restored: true };
  }
  const sampleMetadata = createDefaultSampleMetadata();
  const modules = createDefaultModulesState();
  const kpis = computeAllWorkspaceKpis(modules);
  return { sampleMetadata, modules, kpis, restored: false };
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
  const [kpis, setKpis] = useState<WorkspaceKpis>(initialRef.current.kpis);
  const [storageStatus, setStorageStatus] = useState<StorageSaveStatus>(
    initialRef.current.restored ? 'full' : 'idle'
  );

  // Track last published JSON string per module KPI to avoid redundant state writes
  const lastKpiSigRef = useRef<Record<keyof WorkspaceKpis, string>>({
    xrd: JSON.stringify(initialRef.current.kpis.xrd),
    raman: JSON.stringify(initialRef.current.kpis.raman),
    ftir: JSON.stringify(initialRef.current.kpis.ftir),
    tauc: JSON.stringify(initialRef.current.kpis.tauc),
    bet: JSON.stringify(initialRef.current.kpis.bet),
  });

  // Debounced (800 ms) auto-save to localStorage under phaselab_workspace_v1
  const isFirstMountRef = useRef(true);
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      // Still persist initial snapshot after debounce if nothing was stored yet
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

  const publishXrdKpis = useCallback((kpi: XrdKpis) => {
    const sig = JSON.stringify(kpi);
    if (lastKpiSigRef.current.xrd === sig) return;
    lastKpiSigRef.current.xrd = sig;
    setKpis((prev) => ({ ...prev, xrd: kpi }));
  }, []);

  const publishRamanKpis = useCallback((kpi: RamanKpis) => {
    const sig = JSON.stringify(kpi);
    if (lastKpiSigRef.current.raman === sig) return;
    lastKpiSigRef.current.raman = sig;
    setKpis((prev) => ({ ...prev, raman: kpi }));
  }, []);

  const publishFtirKpis = useCallback((kpi: FtirKpis) => {
    const sig = JSON.stringify(kpi);
    if (lastKpiSigRef.current.ftir === sig) return;
    lastKpiSigRef.current.ftir = sig;
    setKpis((prev) => ({ ...prev, ftir: kpi }));
  }, []);

  const publishTaucKpis = useCallback((kpi: TaucKpis) => {
    const sig = JSON.stringify(kpi);
    if (lastKpiSigRef.current.tauc === sig) return;
    lastKpiSigRef.current.tauc = sig;
    setKpis((prev) => ({ ...prev, tauc: kpi }));
  }, []);

  const publishBetKpis = useCallback((kpi: BetKpis) => {
    const sig = JSON.stringify(kpi);
    if (lastKpiSigRef.current.bet === sig) return;
    lastKpiSigRef.current.bet = sig;
    setKpis((prev) => ({ ...prev, bet: kpi }));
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
      lastKpiSigRef.current = {
        xrd: JSON.stringify(session.kpis.xrd),
        raman: JSON.stringify(session.kpis.raman),
        ftir: JSON.stringify(session.kpis.ftir),
        tauc: JSON.stringify(session.kpis.tauc),
        bet: JSON.stringify(session.kpis.bet),
      };
      setSampleMetadata(session.sampleMetadata);
      setModules(session.modules);
      setKpis(session.kpis);
      return { ok: true, sampleName: session.sampleMetadata.sampleName };
    },
    []
  );

  const resetWorkspace = useCallback(() => {
    const freshMeta = createDefaultSampleMetadata();
    const freshModules = createDefaultModulesState();
    const freshKpis = computeAllWorkspaceKpis(freshModules);
    lastKpiSigRef.current = {
      xrd: JSON.stringify(freshKpis.xrd),
      raman: JSON.stringify(freshKpis.raman),
      ftir: JSON.stringify(freshKpis.ftir),
      tauc: JSON.stringify(freshKpis.tauc),
      bet: JSON.stringify(freshKpis.bet),
    };
    setSampleMetadata(freshMeta);
    setModules(freshModules);
    setKpis(freshKpis);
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
      kpis,
      storageStatus,
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
      publishXrdKpis,
      publishRamanKpis,
      publishFtirKpis,
      publishTaucKpis,
      publishBetKpis,
      exportSessionFile,
      importSessionJson,
      resetWorkspace,
    }),
    [
      sampleMetadata,
      modules,
      kpis,
      storageStatus,
      updateSampleMetadata,
      setXrdState,
      setRamanState,
      setFtirState,
      setTaucState,
      setBetState,
      publishXrdKpis,
      publishRamanKpis,
      publishFtirKpis,
      publishTaucKpis,
      publishBetKpis,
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
