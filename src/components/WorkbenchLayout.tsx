import React, { useRef, useState } from 'react';
import { FileText, PanelLeftClose, PanelLeftOpen, Upload, X } from 'lucide-react';
import { extractXYColumns } from '../math/parser';
import { isJcampText, parseJcampDx } from '../math/jcamp';
import { isRruffText, parseRruffTxt } from '../math/rruff';
import type { UploadedDataset } from './DataUploader';
import { useFileImport } from '../context/FileImportContext';
import { useToast } from './ToastProvider';
import type { CharacterizationModuleHint } from '../utils/smartParser';
import { DatasetSelector, type DatasetOption } from './ui/DatasetSelector';
import { InspectorSection } from './ui/InspectorSection';

export type PresetOption = DatasetOption;

interface PinnedDatasetHeaderProps {
  presetAriaLabel: string;
  presetValue: string;
  presetOptions: PresetOption[];
  customLabel?: string;
  onSelectPreset: (id: string) => void;
  uploadAccept?: string;
  uploadHint: string;
  moduleHint?: CharacterizationModuleHint;
  allowJcamp?: boolean;
  allowRruff?: boolean;
  activeUpload: UploadedDataset | null;
  onDataLoaded: (dataset: UploadedDataset) => void;
  onClearUpload?: () => void;
}

export const PinnedDatasetHeader: React.FC<PinnedDatasetHeaderProps> = ({
  presetAriaLabel,
  presetValue,
  presetOptions,
  customLabel,
  onSelectPreset,
  uploadAccept = '.csv,.tsv,.xy,.ras,.txt,text/plain,text/csv',
  uploadHint,
  moduleHint,
  allowJcamp = false,
  allowRruff = false,
  activeUpload,
  onDataLoaded,
  onClearUpload,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { importTabularText } = useFileImport();
  const { showToast } = useToast();

  const processFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (allowJcamp && isJcampText(text, file.name)) {
        try {
          const spec = parseJcampDx(text);
          setError(null);
          const yLabel =
            spec.yMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)';
          onDataLoaded({
            fileName: file.name,
            table: {
              headers: ['Wavenumber (cm⁻¹)', yLabel],
              rows: spec.points.map((p) => [p.x, p.y]),
              columnCount: 2,
              delimiterLabel: `JCAMP-DX (${spec.yMode === 'transmittance' ? '%T' : 'Abs'})`,
              skippedHeaderLines: 0,
            },
            xCol: 0,
            yCol: 1,
            points: spec.points,
            jcamp: spec,
          });
          showToast({
            message: `Loaded ${file.name}`,
            detail: `JCAMP-DX · ${spec.points.length.toLocaleString()} pts`,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to parse JCAMP-DX file.';
          setError(`${file.name}: ${msg}`);
          showToast({ message: `Could not parse ${file.name}`, detail: msg, tone: 'error' });
        }
        return;
      }

      if (allowRruff && isRruffText(text, file.name)) {
        try {
          const rruff = parseRruffTxt(text, file.name);
          setError(null);
          onDataLoaded({
            fileName: file.name,
            table: {
              headers: ['Raman Shift (cm⁻¹)', 'Intensity'],
              rows: rruff.points.map((p) => [p.x, p.y]),
              columnCount: 2,
              delimiterLabel: rruff.rruffId ? `RRUFF (${rruff.rruffId})` : 'RRUFF ASCII',
              skippedHeaderLines: 0,
            },
            xCol: 0,
            yCol: 1,
            points: rruff.points,
            rruff,
          });
          showToast({
            message: `Loaded ${file.name}`,
            detail: `RRUFF · ${rruff.points.length.toLocaleString()} pts`,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to parse RRUFF .txt file.';
          setError(`${file.name}: ${msg}`);
          showToast({ message: `Could not parse ${file.name}`, detail: msg, tone: 'error' });
        }
        return;
      }

      importTabularText(text, file.name, {
        moduleHint,
        onDataLoaded: (points, confirmedName, meta) => {
          setError(null);
          if (!meta) return;
          const xIdx = Math.max(0, meta.table.headers.indexOf(meta.xHeader));
          const yIdx = Math.max(
            0,
            meta.table.headers.findIndex((h, idx) => h === meta.yHeader && idx !== xIdx)
          );
          onDataLoaded({
            fileName: confirmedName,
            table: meta.table,
            xCol: xIdx,
            yCol: yIdx >= 0 ? yIdx : Math.min(1, meta.table.columnCount - 1),
            points,
          });
        },
        onError: (msg) => setError(`${file.name}: ${msg}`),
      });
    };
    reader.onerror = () => {
      setError(`Could not read "${file.name}".`);
    };
    reader.readAsText(file);
  };

  const handleColSwitch = (nextX: number, nextY: number) => {
    if (!activeUpload) return;
    const points = extractXYColumns(activeUpload.table, nextX, nextY);
    onDataLoaded({
      ...activeUpload,
      xCol: nextX,
      yCol: nextY,
      points,
    });
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) processFile(file);
      }}
      data-testid="pinned-dataset-header"
      className={`border-b border-[var(--border-hairline)] p-3 shrink-0 space-y-2 transition-colors ${
        isDragging ? 'bg-[var(--bg-hover)]' : 'bg-[var(--bg-inspector)]'
      }`}
    >
      {/* Top Row: DATASET label + compact Upload button */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[var(--ink-secondary)]">
          Dataset
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept={uploadAccept}
          aria-label={`Upload ${presetAriaLabel} file`}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) processFile(file);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title={`Upload or drop file (${uploadHint})`}
          className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors shrink-0 whitespace-nowrap"
        >
          <Upload className="w-3 h-3 text-[var(--ink-secondary)]" aria-hidden="true" />
          <span>Upload</span>
        </button>
      </div>

      {/* Second Row: Full-width custom archival preset selector popover */}
      <DatasetSelector
        ariaLabel={presetAriaLabel}
        value={presetValue}
        options={presetOptions}
        customLabel={customLabel}
        onSelect={onSelectPreset}
      />

      {error && (
        <div
          role="alert"
          className="px-2 py-1 text-[11px] text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-[var(--radius-control)]"
        >
          {error}
        </div>
      )}

      {activeUpload && (
        <div className="px-2 py-1.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <FileText className="w-3 h-3 text-[var(--ink-secondary)] shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium text-[var(--ink-primary)] truncate">
                {activeUpload.fileName}
              </span>
            </div>
            {onClearUpload && (
              <button
                type="button"
                onClick={onClearUpload}
                aria-label={`Remove uploaded file ${activeUpload.fileName}`}
                className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="text-[10px] font-mono text-[var(--ink-muted)]">
            {activeUpload.table.rows.length} pts · {activeUpload.table.columnCount} cols ·{' '}
            {activeUpload.table.delimiterLabel}
          </div>
          {activeUpload.table.columnCount > 2 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              <label className="block">
                <span className="block text-[10px] text-[var(--ink-muted)] mb-0.5">X Col</span>
                <select
                  value={activeUpload.xCol}
                  onChange={(e) => handleColSwitch(Number(e.target.value), activeUpload.yCol)}
                  className="w-full h-6 px-1.5 text-[11px] font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)]"
                >
                  {activeUpload.table.headers.map((h, idx) => (
                    <option key={`x-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] text-[var(--ink-muted)] mb-0.5">Y Col</span>
                <select
                  value={activeUpload.yCol}
                  onChange={(e) => handleColSwitch(activeUpload.xCol, Number(e.target.value))}
                  className="w-full h-6 px-1.5 text-[11px] font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)]"
                >
                  {activeUpload.table.headers.map((h, idx) => (
                    <option key={`y-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const InspectorAccordion = InspectorSection;

export interface ModuleWorkbenchProps {
  datasetHeader: React.ReactNode;
  analyzeTabContent: React.ReactNode;
  libraryTabContent: React.ReactNode;
  libraryBadgeCount?: number;
  libraryTabLabel?: string;
  defaultInspectorTab?: 'analyze' | 'library';
  children: React.ReactNode;
}

export const ModuleWorkbench: React.FC<ModuleWorkbenchProps> = ({
  datasetHeader,
  analyzeTabContent,
  libraryTabContent,
  libraryBadgeCount = 0,
  libraryTabLabel = 'Library & Compare',
  defaultInspectorTab = 'analyze',
  children,
}) => {
  const [inspectorTab, setInspectorTab] = useState<'analyze' | 'library'>(defaultInspectorTab);
  const [narrowCollapsed, setNarrowCollapsed] = useState(false);

  return (
    <div className="flex-1 flex flex-row min-h-0 w-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Collapsed 36px Inspector Rail (only below 1280px when collapsed) */}
      {narrowCollapsed && (
        <aside
          data-testid="left-inspector-collapsed"
          className="xl:hidden w-9 shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-inspector)] flex flex-col items-center py-2.5 gap-3"
        >
          <button
            type="button"
            onClick={() => setNarrowCollapsed(false)}
            aria-label="Expand inspector sidebar"
            title="Expand inspector sidebar"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
          </button>
          <span
            className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)] select-none"
            style={{ writingMode: 'vertical-rl' }}
          >
            Inspector
          </span>
        </aside>
      )}

      {/* Edge-to-Edge Docked Left Inspector: 312px (>=1366px), 280px (1280-1365px), collapsible (<1280px) */}
      <aside
        data-testid="left-inspector"
        className={`${
          narrowCollapsed ? 'hidden xl:flex' : 'flex'
        } w-[280px] min-[1366px]:w-[312px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-inspector)] flex-col min-h-0 overflow-hidden`}
      >
        {/* Zone 1: Pinned Dataset Header */}
        <div className="relative shrink-0">
          {datasetHeader}
          {/* Collapse button visible only on viewports <1280px */}
          <button
            type="button"
            onClick={() => setNarrowCollapsed(true)}
            aria-label="Collapse inspector sidebar"
            title="Collapse inspector sidebar"
            className="xl:hidden absolute top-2.5 right-[84px] h-6 w-6 inline-flex items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Zone 2: Unified 2-Tab Inspector Switcher (Analyze | Library & Compare) */}
        <div
          role="tablist"
          aria-label="Inspector sections"
          className="grid grid-cols-2 h-9 border-b border-[var(--border-hairline)] bg-[var(--bg-inspector)] shrink-0 text-xs font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === 'analyze'}
            onClick={() => setInspectorTab('analyze')}
            className={`relative h-full px-2 text-center transition-colors whitespace-nowrap flex items-center justify-center ${
              inspectorTab === 'analyze'
                ? 'text-[var(--ink-primary)] bg-[var(--bg-canvas)]/75'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span>Analyze</span>
            {inspectorTab === 'analyze' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--ink-primary)]"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === 'library'}
            onClick={() => setInspectorTab('library')}
            className={`relative h-full px-2 text-center transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${
              inspectorTab === 'library'
                ? 'text-[var(--ink-primary)] bg-[var(--bg-canvas)]/75'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <span className="truncate">{libraryTabLabel}</span>
            {libraryBadgeCount > 0 && (
              <span className="font-mono text-[10.5px] text-[var(--ink-muted)] shrink-0">
                ({libraryBadgeCount})
              </span>
            )}
            {inspectorTab === 'library' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--ink-primary)]"
              />
            )}
          </button>
        </div>

        {/* Zone 3: Independently Scrollable Inspector Body */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {inspectorTab === 'analyze' ? analyzeTabContent : libraryTabContent}
        </div>
      </aside>

      {/* Pure White Right Main Analysis Canvas (100vh locked for KpiStrip + SplitPane) */}
      <div className="flex-1 min-w-0 min-h-0 bg-[var(--bg-canvas)] overflow-hidden flex flex-col">
        {children}
      </div>
    </div>
  );
};

export interface AnalysisDockTab {
  id: string;
  label: string;
  content: React.ReactNode;
  flush?: boolean;
}

interface AnalysisDockProps {
  tabs: AnalysisDockTab[];
  activeTabId: string;
  onChangeTab: (id: string) => void;
  ariaLabel?: string;
}

export const AnalysisDock: React.FC<AnalysisDockProps> = ({
  tabs,
  activeTabId,
  onChangeTab,
  ariaLabel = 'Secondary analysis views',
}) => {
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <section
      data-testid="analysis-dock"
      className="bg-[var(--bg-canvas)] flex-1 min-h-0 flex flex-col overflow-hidden"
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex items-center h-9 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 overflow-x-auto shrink-0"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeTab?.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(tab.id)}
              className={`relative h-full px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center ${
                active
                  ? 'text-[var(--ink-primary)]'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--ink-primary)]"
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        className={`flex-1 min-h-0 bg-[var(--bg-canvas)] ${
          activeTab?.flush
            ? 'p-0 flex flex-col overflow-hidden'
            : 'p-4 overflow-y-auto'
        }`}
      >
        {activeTab?.content}
      </div>
    </section>
  );
};

interface InlineEmptyBarProps {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  disabled?: boolean;
}

export const InlineEmptyBar: React.FC<InlineEmptyBarProps> = ({
  message,
  actionLabel,
  onAction,
  disabled = false,
}) => (
  <div className="py-5 px-4 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
    <p className="text-xs text-[var(--ink-secondary)]">{message}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
