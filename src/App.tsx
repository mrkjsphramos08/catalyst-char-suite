import React, { useState } from 'react';
import { XrdModule } from './modules/XrdModule';
import { RamanModule } from './modules/RamanModule';
import { FtirModule } from './modules/FtirModule';
import { TaucModule } from './modules/TaucModule';
import { BetModule } from './modules/BetModule';

type ModuleId = 'xrd' | 'raman' | 'ftir' | 'tauc' | 'bet';

const MODULES: Array<{ id: ModuleId; label: string; shortLabel: string }> = [
  { id: 'xrd', label: 'XRD', shortLabel: 'XRD' },
  { id: 'raman', label: 'Raman', shortLabel: 'Raman' },
  { id: 'ftir', label: 'FTIR', shortLabel: 'FTIR' },
  { id: 'tauc', label: 'UV-Vis / Tauc', shortLabel: 'UV-Vis' },
  { id: 'bet', label: 'BET Physisorption', shortLabel: 'BET' },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('xrd');

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-[#111318] flex flex-col">
      {/* Slim Top Workbench Header */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E2E4E9]">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line Brand Title */}
          <span className="text-base font-semibold tracking-tight text-[#111318] whitespace-nowrap shrink-0">
            PhaseLab
          </span>

          {/* Zone 2: Module Tab Bar */}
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
                  onClick={() => {
                    setActiveModule(mod.id);
                    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
                  }}
                  className={`relative h-full px-2.5 sm:px-3.5 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 flex items-center ${
                    isActive
                      ? 'text-[#1D4ED8]'
                      : 'text-[#5A6070] hover:text-[#111318]'
                  }`}
                >
                  <span className="hidden sm:inline">{mod.label}</span>
                  <span className="sm:hidden">{mod.shortLabel}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#1D4ED8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Subtle Offline/Live Indicator (clean unboxed text) */}
          <div className="hidden md:block text-xs font-mono text-[#5A6070] whitespace-nowrap shrink-0">
            Client-Side Math · Live COD &amp; NIST
          </div>
        </div>
      </header>

      {/* Main Workbench Canvas */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-4">
        {activeModule === 'xrd' && <XrdModule />}
        {activeModule === 'raman' && <RamanModule />}
        {activeModule === 'ftir' && <FtirModule />}
        {activeModule === 'tauc' && <TaucModule />}
        {activeModule === 'bet' && <BetModule />}
      </main>
    </div>
  );
}
