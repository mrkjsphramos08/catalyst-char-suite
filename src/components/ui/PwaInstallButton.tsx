import React, { useRef, useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useFocusTrap } from '../../hooks/useFocusTrap';

/**
 * Unobtrusive archival header button for installing PhaseLab as a standalone PWA.
 * Renders only when `beforeinstallprompt` fires or on iOS Safari (never in standalone mode),
 * preserving 0px desktop layout shift when already installed or unsupported.
 */
export const PwaInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap({
    containerRef: dialogRef,
    isOpen: showIOSGuide,
    onClose: () => setShowIOSGuide(false),
  });

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install PhaseLab desktop app for offline use"
        data-testid="pwa-install-btn"
        className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
      >
        <MonitorDown className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden lg:inline">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install PhaseLab on iPhone or iPad"
          data-testid="pwa-ios-install-btn"
          className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
        >
          <MonitorDown className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Install</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-popover)] shadow-[var(--shadow-popover)] p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="ios-install-title" className="text-sm font-semibold text-[var(--ink-primary)]">
                  Install PhaseLab on iOS
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[3px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <ol className="text-xs text-[var(--ink-secondary)] space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-[var(--ink-primary)]">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Select <strong className="text-[var(--ink-primary)]">Add to Home Screen</strong> to launch PhaseLab offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-8 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
