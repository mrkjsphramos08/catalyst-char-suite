import React from 'react';
import { classifyFitQuality } from '../../utils/fitDiagnostics';

export interface FitQualityChipProps {
  rSquared: number | null | undefined;
  /** Optional custom threshold for "Good" tier (default 0.99; e.g. 0.98 for Tauc). */
  goodMin?: number;
  moderateMin?: number;
  className?: string;
}

/**
 * Compact archival fit-quality chip pairing status dot + R² + non-color text label
 * (Good / Moderate / Poor fit) for WCAG 2.2 AA color independence.
 */
export const FitQualityChip: React.FC<FitQualityChipProps> = ({
  rSquared,
  goodMin,
  moderateMin,
  className = '',
}) => {
  const assessment = classifyFitQuality(rSquared, { goodMin, moderateMin });
  if (!assessment) return null;

  const toneStyle =
    assessment.tone === 'pass'
      ? {
          badge: 'bg-[var(--status-pass-bg)] text-[var(--status-pass)] border-[var(--status-pass)]/30',
          dot: 'bg-[var(--status-pass)]',
        }
      : assessment.tone === 'warn'
        ? {
            badge:
              'bg-[var(--status-warn-bg)] text-[var(--status-warn)] border-[var(--status-warn)]/30',
            dot: 'bg-[var(--status-warn)]',
          }
        : {
            badge:
              'bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error)]/30',
            dot: 'bg-[var(--status-error)]',
          };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[var(--radius-xs)] border text-[11px] font-mono tabular-nums leading-tight ${toneStyle.badge} ${className}`}
      title={`Coefficient of determination R² = ${assessment.formattedR2} (${assessment.label})`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${toneStyle.dot}`}
        aria-hidden="true"
      />
      <span>R² {assessment.formattedR2}</span>
      <span className="opacity-60" aria-hidden="true">
        ·
      </span>
      <span className="font-sans font-medium">{assessment.label}</span>
    </span>
  );
};
