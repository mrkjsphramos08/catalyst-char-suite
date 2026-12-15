import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileText,
  Pencil,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { XrdModule } from './modules/XrdModule';
import { RamanModule } from './modules/RamanModule';
import { FtirModule } from './modules/FtirModule';
import { TaucModule } from './modules/TaucModule';
import { BetModule } from './modules/BetModule';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { SampleDossierModal } from './components/SampleDossierModal';
import type { ModuleId } from './utils/workspace';

const MODULES: Array<{ id: ModuleId; label: string; shortLabel: string }> = [
  { id: 'xrd', label: 'XRD', shortLabel: 'XRD' },
  { id: 'raman', label: 'Raman', shortLabel: 'Raman' },
  { id: 'ftir', label: 'FTIR', shortLabel: 'FTIR' },
  { id: 'tauc', label: 'UV-Vis / Tauc', shortLabel: 'UV-Vis' },
  { id: 'bet', label: 'BET', shortLabel: 'BET' },
];

interface SessionBanner {
  tone: 'success' | 'error';
  message: string;
}

const WorkbenchShell: React.FC = () => {
  const [activeModule, setActiveModule] = useState<ModuleId>('xrd');
  const [dossierOpen, setDossierOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isDraggingSession, setIsDraggingSession] = useState(false);
  const [banner, setBanner] = useState<SessionBanner | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const {
    sampleMetadata,
    storageStatus,
    updateSampleMetadata,
    exportSessionFile,
    importSessionJson,
    resetWorkspace,
  } = useWorkspace();

  useEffect(() => {
    if (isEditingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [isEditingName]);

  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [banner]);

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
    setBanner({ tone: 'success', message: `Saved workspace session to ${filename}.` });
  };

  const handleLoadSessionFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const res = importSessionJson(text);
      if (res.ok) {
        setBanner({
          tone: 'success',
          message: `Restored session "${res.sampleName}" across all 5 modules.`,
        });
      } else {
        setBanner({ tone: 'error', message: res.error });
      }
    };
    reader.onerror = () => {
      setBanner({ tone: 'error', message: `Could not read file "${file.name}".` });
    };
    reader.readAsText(file);
  };

  const handleConfirmReset = () => {
    resetWorkspace();
    setResetConfirmOpen(false);
    setBanner({
      tone: 'success',
      message: 'Restored default presets and settings across all 5 modules.',
    });
  };

  const statusText =
    storageStatus === 'full'
      ? 'Saved'
      : storageStatus === 'settings-only'
      ? 'Settings saved'
      : null;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-white text-[#141413] print:h-auto print:w-auto print:overflow-visible">
      {/* Compact 44px Pure White Top Bar (supports dropping .phaselab.json) */}
      <header
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingSession(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setIsDraggingSession(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingSession(false);
          const file = e.dataTransfer.files?.[0];
          if (file) handleLoadSessionFile(file);
        }}
        className={`no-print h-11 shrink-0 border-b px-4 flex items-center justify-between gap-4 transition-colors z-30 ${
          isDraggingSession
            ? 'bg-[#EFEFEC] border-[#18181B]'
            : 'bg-white border-[#E4E4E0]'
        }`}
      >
        {/* Left: Brand Title / Inline-Editable Sample Name + Muted Saved Indicator */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <span className="text-sm font-semibold tracking-tight text-[#141413] whitespace-nowrap shrink-0">
            PhaseLab
          </span>
          <span className="text-[#D4D4CE] select-none hidden sm:inline" aria-hidden="true">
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
              className="w-32 sm:w-40 h-7 px-1.5 text-xs font-mono font-medium text-[#141413] bg-white border border-[#18181B] rounded focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={startEditName}
              aria-label={`Sample name: ${sampleMetadata.sampleName}. Click to rename`}
              title="Click to rename sample"
              className="group inline-flex items-center gap-1.5 max-w-[140px] sm:max-w-[175px] px-1.5 py-0.5 text-xs font-mono font-medium text-[#141413] hover:bg-[#EFEFEC] rounded transition-colors whitespace-nowrap"
            >
              <span className="truncate">{sampleMetadata.sampleName}</span>
              <Pencil
                className="w-3 h-3 text-[#8A8A84] group-hover:text-[#141413] shrink-0"
                aria-hidden="true"
              />
            </button>
          )}

          {statusText && (
            <span
              data-testid="storage-status"
              className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono text-[#8A8A84] ml-1 whitespace-nowrap"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#0F766E]" aria-hidden="true" />
              <span>{statusText}</span>
            </span>
          )}
        </div>

        {/* Center: Full-Height Module Tabs with Sharp 2px Obsidian Active Indicator */}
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
                onClick={() => setActiveModule(mod.id)}
                className={`relative h-full px-2 sm:px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center ${
                  isActive
                    ? 'text-[#141413]'
                    : 'text-[#575753] hover:text-[#141413]'
                }`}
              >
                <span className="hidden md:inline">{mod.label}</span>
                <span className="md:hidden">{mod.shortLabel}</span>
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#141413]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Minimal Ghost Buttons + 1px Divider + Solid Obsidian Sample Dossier Button */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleSaveSession}
            title="Save workspace session (.phaselab.json)"
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC] rounded transition-colors whitespace-nowrap shrink-0"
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
            title="Load workspace session (.phaselab.json) or drop file onto header"
            className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Load</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setResetConfirmOpen((v) => !v)}
              aria-expanded={resetConfirmOpen}
              title="Reset all 5 modules to default presets"
              className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[#575753] hover:text-[#C81E1E] hover:bg-[#FEF2F2] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Reset</span>
            </button>

            {resetConfirmOpen && (
              <div
                role="dialog"
                aria-label="Confirm workspace reset"
                data-testid="reset-confirm-popover"
                className="absolute right-0 mt-1.5 w-64 bg-white border border-[#D4D4CE] rounded shadow-md p-3 z-40 space-y-2.5"
              >
                <p className="text-xs text-[#141413] leading-snug">
                  Reset sample metadata and restore default presets across all 5 modules?
                </p>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setResetConfirmOpen(false)}
                    className="h-7 px-2.5 text-xs font-medium text-[#575753] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmReset}
                    className="h-7 px-2.5 text-xs font-medium text-white bg-[#C81E1E] hover:bg-[#991B1B] rounded"
                  >
                    Reset All
                  </button>
                </div>
              </div>
            )}
          </div>

          <span className="h-4 w-px bg-[#E4E4E0] mx-1.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              setResetConfirmOpen(false);
              setDossierOpen(true);
            }}
            className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sample Dossier</span>
          </button>
        </div>
      </header>

      {/* Brief Session Confirmation / Error Banner */}
      {banner && (
        <div
          role={banner.tone === 'error' ? 'alert' : 'status'}
          data-testid="session-banner"
          className={`no-print shrink-0 border-b text-xs ${
            banner.tone === 'error'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#F7F7F5] border-[#E4E4E0] text-[#141413]'
          }`}
        >
          <div className="px-4 py-1.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {banner.tone === 'success' && (
                <Check className="w-3.5 h-3.5 text-[#0F766E] shrink-0" aria-hidden="true" />
              )}
              <span>{banner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notification"
              className="p-0.5 text-[#575753] hover:text-[#141413]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Full-Bleed Docked Two-Column Workspace */}
      <main className="no-print flex-1 flex min-h-0 overflow-hidden">
        {activeModule === 'xrd' && <XrdModule />}
        {activeModule === 'raman' && <RamanModule />}
        {activeModule === 'ftir' && <FtirModule />}
        {activeModule === 'tauc' && <TaucModule />}
        {activeModule === 'bet' && <BetModule />}
      </main>

      {/* Unified Sample Dossier Summary Modal */}
      <SampleDossierModal open={dossierOpen} onClose={() => setDossierOpen(false)} />
    </div>
  );
};

export default function App() {
  return (
    <WorkspaceProvider>
      <WorkbenchShell />
    </WorkspaceProvider>
  );
}
