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
    <div
      className={
        inline
          ? 'space-y-4'
          : 'px-4 pb-4 pt-3 border-t border-[var(--border-hairline)] space-y-4'
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {equations.map((eq, idx) => (
          <div
            key={idx}
            className="p-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] space-y-1.5"
          >
            <div className="text-xs font-semibold text-[var(--ink-primary)]">{eq.name}</div>
            <div className="font-mono text-xs text-[var(--ink-primary)] bg-[var(--bg-canvas)] px-2.5 py-1.5 border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-x-auto">
              {eq.formula}
            </div>
            <p className="text-[11px] text-[var(--ink-secondary)] leading-relaxed">{eq.notes}</p>
          </div>
        ))}
      </div>

      {assumptions.length > 0 && (
        <div className="pt-3 border-t border-[var(--border-hairline)]">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)] mb-1.5">
            Methodological Assumptions · {moduleTitle}
          </h3>
          <ul className="space-y-1 text-xs text-[var(--ink-secondary)] list-disc pl-4">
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
    <section className="bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-[var(--bg-inspector)] transition-colors"
      >
        <div className="flex items-center gap-2">
          {open ? (
            <ChevronDown
              className="w-3.5 h-3.5 text-[var(--ink-secondary)]"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="w-3.5 h-3.5 text-[var(--ink-secondary)]"
              aria-hidden="true"
            />
          )}
          <span className="text-xs font-semibold text-[var(--ink-primary)]">
            Equations &amp; Assumptions
          </span>
          <span className="text-xs text-[var(--ink-secondary)]">· {moduleTitle}</span>
        </div>
        <span className="text-[11px] font-mono text-[var(--ink-muted)]">
          {open ? 'Hide' : `${equations.length} formulas`}
        </span>
      </button>

      {open && body}
    </section>
  );
};
