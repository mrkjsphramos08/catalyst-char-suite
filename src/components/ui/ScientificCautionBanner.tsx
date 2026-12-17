import React from 'react';
import { AlertTriangle, AlertCircle } from 'lucide-react';
import type { ScientificCaution } from '../../utils/fitDiagnostics';

export interface ScientificCautionBannerProps {
  cautions: ScientificCaution[];
  className?: string;
}

/**
 * Compact archival scientific caution notice list.
 * Pairs semantic status icon + explicit text prefix ("Caution:" / "Invalid:") with
 * WCAG AA token contrast so meaning is never conveyed by color alone.
 */
export const ScientificCautionBanner: React.FC<ScientificCautionBannerProps> = ({
  cautions,
  className = '',
}) => {
  if (cautions.length === 0) return null;

  return (
    <div className={`space-y-1.5 ${className}`} aria-live="polite">
      {cautions.map((c) => {
        const isError = c.tone === 'error';
        return (
          <div
            key={c.id}
            role={isError ? 'alert' : 'note'}
            className={`flex items-start gap-1.5 px-2 py-1.5 rounded-[var(--radius-control)] border text-[11px] leading-snug ${
              isError
                ? 'bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]/30'
                : 'bg-[var(--status-warn-bg)] text-[var(--status-warn)] border-[var(--status-warn)]/30'
            }`}
          >
            {isError ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <p className="min-w-0 flex-1 font-sans">
              <span className="font-semibold">{isError ? 'Invalid: ' : 'Caution: '}</span>
              {c.message}
            </p>
          </div>
        );
      })}
    </div>
  );
};
