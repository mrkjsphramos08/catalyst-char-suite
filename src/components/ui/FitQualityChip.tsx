import React from 'react';
import { classifyFitQuality } from '../../utils/fitDiagnostics';

export interface FitQualityChipProps {
  rSquared: number | null | undefined;
  /** Optional custom threshold for "Good" tier (default 0.99; e.g. 0.98 for Tauc). */
  goodMin?: number;
  moderateMin?: number;
  /** Render the verbose text tier ("· Good") inline; defaults to false so narrow accordion headers never clip. */
  showLabel?: boolean;
  className?: string;
}

/**
 * Compact archival fit-quality chip pairing status dot + R² value, exposing full
 * Good / Moderate / Poor assessment via title and aria-label.
 */
export const FitQualityChip: React.FC<FitQualityChipProps> = ({
  rSquared,
  goodMin,
  moderateMin,
  showLabel = false,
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

  const fullSummary = `Coefficient of determination R² = ${assessment.formattedR2} (${assessment.label})`;

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[var(--radius-xs)] border text-[10.5px] font-mono tabular-nums leading-tight whitespace-nowrap shrink-0 ${toneStyle.badge} ${className}`}
      title={fullSummary}
      aria-label={fullSummary}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${toneStyle.dot}`}
        aria-hidden="true"
      />
      <span>R² {assessment.formattedR2}</span>
      {showLabel && (
        <>
          <span className="opacity-60" aria-hidden="true">
            ·
          </span>
          <span className="font-sans font-medium">{assessment.label}</span>
        </>
      )}
    </span>
  );
};
