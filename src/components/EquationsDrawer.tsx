import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export interface EquationItem {
  name: string;
  formula: string;
  notes: string;
}

interface EquationsDrawerProps {
  moduleTitle: string;
  equations: EquationItem[];
  assumptions: string[];
}

export const EquationsDrawer: React.FC<EquationsDrawerProps> = ({
  moduleTitle,
  equations,
  assumptions,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <section className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-[#F7F7F5]/70 transition-colors"
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#5A6070]" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#5A6070]" aria-hidden="true" />
          )}
          <span className="text-xs font-semibold text-[#111318]">
            Equations &amp; Assumptions
          </span>
          <span className="text-xs text-[#5A6070]">· {moduleTitle}</span>
        </div>
        <span className="text-[11px] font-mono text-[#5A6070]">
          {open ? 'Hide' : `${equations.length} formulas`}
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-[#E2E4E9] space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {equations.map((eq, idx) => (
              <div
                key={idx}
                className="p-3 bg-[#F7F7F5] border border-[#E2E4E9] rounded space-y-1"
              >
                <div className="text-xs font-semibold text-[#111318]">{eq.name}</div>
                <div className="font-mono text-xs text-[#1D4ED8] bg-white px-2.5 py-1.5 border border-[#E2E4E9] rounded overflow-x-auto">
                  {eq.formula}
                </div>
                <p className="text-[11px] text-[#5A6070] leading-relaxed">{eq.notes}</p>
              </div>
            ))}
          </div>

          {assumptions.length > 0 && (
            <div className="pt-2 border-t border-[#E2E4E9]">
              <h3 className="text-[11px] font-semibold text-[#5A6070] mb-1.5">
                Methodological Assumptions
              </h3>
              <ul className="space-y-1 text-xs text-[#5A6070] list-disc pl-4">
                {assumptions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
