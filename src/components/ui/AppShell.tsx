import React, { useState } from 'react';
import { Monitor, X } from 'lucide-react';

export interface AppShellProps {
  header: React.ReactNode;
  children: React.ReactNode;
  overlay?: React.ReactNode;
  modal?: React.ReactNode;
  onDragEnter?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDragLeave?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
}

export const AppShell: React.FC<AppShellProps> = ({
  header,
  children,
  overlay,
  modal,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
}) => {
  const [narrowBannerDismissed, setNarrowBannerDismissed] = useState(false);

  return (
    <div
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="relative h-screen w-screen overflow-hidden flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] print:h-auto print:w-auto print:overflow-visible"
    >
      {overlay}

      {/* Fixed 44px Archival Top Bar */}
      <header className="no-print h-[var(--header-height)] shrink-0 border-b bg-[var(--bg-canvas)] border-[var(--border-hairline)] px-4 flex items-center justify-between gap-4 z-30">
        {header}
      </header>

      {/* Dismissible Narrow-Viewport Desktop Notice (<1024px) */}
      {!narrowBannerDismissed && (
        <div
          role="status"
          data-testid="desktop-width-banner"
          className="no-print lg:hidden shrink-0 px-4 py-1.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between gap-3 text-[11px] text-[var(--ink-secondary)]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
            <span className="truncate">
              PhaseLab is designed for desktop analysis (≥1280px). Some panels may scroll compactly.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNarrowBannerDismissed(true)}
            aria-label="Dismiss desktop width notice"
            className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] rounded-[var(--radius-control)] shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Full-Height Docked Workspace Stage */}
      <main className="no-print flex-1 flex min-h-0 overflow-hidden">{children}</main>

      {modal}
    </div>
  );
};
