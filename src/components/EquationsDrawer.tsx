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
  inline?: boolean;
}

export const EquationsDrawer: React.FC<EquationsDrawerProps> = ({
  moduleTitle,
  equations,
  assumptions,
  inline = false,
}) => {
  const [open, setOpen] = useState(inline);

  const body = (
    <div className={inline ? 'space-y-4' : 'px-4 pb-4 pt-3 border-t border-[#E4E4E0] space-y-4'}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {equations.map((eq, idx) => (
          <div
            key={idx}
            className="p-3 bg-[#FAFAF9] border border-[#E4E4E0] rounded space-y-1.5"
          >
            <div className="text-xs font-semibold text-[#141413]">{eq.name}</div>
            <div className="font-mono text-xs text-[#141413] bg-white px-2.5 py-1.5 border border-[#E4E4E0] rounded overflow-x-auto">
              {eq.formula}
            </div>
            <p className="text-[11px] text-[#575753] leading-relaxed">{eq.notes}</p>
          </div>
        ))}
      </div>

      {assumptions.length > 0 && (
        <div className="pt-3 border-t border-[#E4E4E0]">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[#575753] mb-1.5">
            Methodological Assumptions · {moduleTitle}
          </h3>
          <ul className="space-y-1 text-xs text-[#575753] list-disc pl-4">
            {assumptions.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  if (inline) {
    return <div data-testid="equations-inline">{body}</div>;
  }

  return (
    <section className="bg-white border border-[#E4E4E0] rounded overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-[#F7F7F5] transition-colors"
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
          )}
          <span className="text-xs font-semibold text-[#141413]">
            Equations &amp; Assumptions
          </span>
          <span className="text-xs text-[#575753]">· {moduleTitle}</span>
        </div>
        <span className="text-[11px] font-mono text-[#8A8A84]">
          {open ? 'Hide' : `${equations.length} formulas`}
        </span>
      </button>

      {open && body}
    </section>
  );
};
