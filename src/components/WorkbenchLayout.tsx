import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Upload, X } from 'lucide-react';
import { extractXYColumns } from '../math/parser';
import { isJcampText, parseJcampDx } from '../math/jcamp';
import { isRruffText, parseRruffTxt } from '../math/rruff';
import type { UploadedDataset } from './DataUploader';
import { useFileImport } from '../context/FileImportContext';
import { useToast } from './ToastProvider';
import type { CharacterizationModuleHint } from '../utils/smartParser';

export interface PresetOption {
  id: string;
  label: string;
  title?: string;
}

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
      className={`border-b border-[#E4E4E0] p-3 shrink-0 space-y-2 transition-colors ${
        isDragging ? 'bg-[#EFEFEC]' : 'bg-[#F7F7F5]'
      }`}
    >
      {/* Top Row: DATASET label + compact Upload button */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#575753]">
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
          className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded transition-colors shrink-0 whitespace-nowrap"
        >
          <Upload className="w-3 h-3 text-[#575753]" aria-hidden="true" />
          <span>Upload</span>
        </button>
      </div>

      {/* Second Row: Unclamped full-width preset selector */}
      <select
        aria-label={presetAriaLabel}
        value={presetValue}
        onChange={(e) => {
          if (e.target.value !== '__custom__') {
            onSelectPreset(e.target.value);
          }
        }}
        className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
      >
        {presetOptions.map((opt) => (
          <option key={opt.id} value={opt.id} title={opt.title ?? opt.label}>
            {opt.label}
          </option>
        ))}
        {presetValue === '__custom__' && (
          <option value="__custom__">Loaded: {customLabel ?? 'Custom'}</option>
        )}
      </select>

      {error && (
        <div
          role="alert"
          className="px-2 py-1 text-[11px] text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded"
        >
          {error}
        </div>
      )}

      {activeUpload && (
        <div className="px-2 py-1.5 bg-white border border-[#E4E4E0] rounded space-y-1.5">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <FileText className="w-3 h-3 text-[#575753] shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-medium text-[#141413] truncate">
                {activeUpload.fileName}
              </span>
            </div>
            {onClearUpload && (
              <button
                type="button"
                onClick={onClearUpload}
                aria-label={`Remove uploaded file ${activeUpload.fileName}`}
                className="p-0.5 text-[#8A8A84] hover:text-[#141413]"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="text-[10px] font-mono text-[#8A8A84]">
            {activeUpload.table.rows.length} pts · {activeUpload.table.columnCount} cols ·{' '}
            {activeUpload.table.delimiterLabel}
          </div>
          {activeUpload.table.columnCount > 2 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#E4E4E0]">
              <label className="block">
                <span className="block text-[10px] text-[#8A8A84] mb-0.5">X Col</span>
                <select
                  value={activeUpload.xCol}
                  onChange={(e) => handleColSwitch(Number(e.target.value), activeUpload.yCol)}
                  className="w-full h-6 px-1.5 text-[11px] font-mono bg-white border border-[#D4D4CE] rounded text-[#141413]"
                >
                  {activeUpload.table.headers.map((h, idx) => (
                    <option key={`x-${idx}`} value={idx}>
                      {idx + 1}: {h}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] text-[#8A8A84] mb-0.5">Y Col</span>
                <select
                  value={activeUpload.yCol}
                  onChange={(e) => handleColSwitch(activeUpload.xCol, Number(e.target.value))}
                  className="w-full h-6 px-1.5 text-[11px] font-mono bg-white border border-[#D4D4CE] rounded text-[#141413]"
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

interface InspectorAccordionProps {
  title: string;
  defaultOpen?: boolean;
  meta?: React.ReactNode;
  children: React.ReactNode;
}

export const InspectorAccordion: React.FC<InspectorAccordionProps> = ({
  title,
  defaultOpen = true,
  meta,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b border-[#E4E4E0] last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#EFEFEC] transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#575753] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#575753] shrink-0" aria-hidden="true" />
          )}
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#141413] truncate">
            {title}
          </span>
        </div>
        {meta && <div className="shrink-0">{meta}</div>}
      </button>

      {open && <div className="px-3 pb-3 pt-1 space-y-2.5">{children}</div>}
    </div>
  );
};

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

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 w-full overflow-hidden bg-white">
      {/* Edge-to-Edge Docked Left Inspector (310px) */}
      <aside
        data-testid="left-inspector"
        className="w-full lg:w-[310px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#E4E4E0] bg-[#F7F7F5] flex flex-col min-h-0 max-h-[44vh] lg:max-h-none"
      >
        {/* Zone 1: Pinned Dataset Header */}
        {datasetHeader}

        {/* Zone 2: 2-Tab Inspector Switcher */}
        <div
          role="tablist"
          aria-label="Inspector sections"
          className="grid grid-cols-2 border-b border-[#E4E4E0] bg-[#F7F7F5] shrink-0 text-xs font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === 'analyze'}
            onClick={() => setInspectorTab('analyze')}
            className={`relative py-2 px-2 text-center transition-colors whitespace-nowrap ${
              inspectorTab === 'analyze'
                ? 'text-[#141413] bg-white/70'
                : 'text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC]'
            }`}
          >
            <span>Analyze</span>
            {inspectorTab === 'analyze' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#141413]"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={inspectorTab === 'library'}
            onClick={() => setInspectorTab('library')}
            className={`relative py-2 px-2 text-center transition-colors whitespace-nowrap ${
              inspectorTab === 'library'
                ? 'text-[#141413] bg-white/70'
                : 'text-[#575753] hover:text-[#141413] hover:bg-[#EFEFEC]'
            }`}
          >
            <span>
              {libraryTabLabel}
              {libraryBadgeCount > 0 ? ` (${libraryBadgeCount})` : ''}
            </span>
            {inspectorTab === 'library' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#141413]"
              />
            )}
          </button>
        </div>

        {/* Zone 3: Scrollable Inspector Body */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {inspectorTab === 'analyze' ? analyzeTabContent : libraryTabContent}
        </div>
      </aside>

      {/* Pure White Right Main Analysis Canvas */}
      <div className="flex-1 min-w-0 bg-white overflow-y-auto flex flex-col">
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
      className="border-t border-[#E4E4E0] bg-white flex-1 shrink-0 flex flex-col"
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex items-center border-b border-[#E4E4E0] bg-[#FAFAF9] px-4 overflow-x-auto shrink-0"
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
              className={`relative px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'text-[#141413]'
                  : 'text-[#575753] hover:text-[#141413]'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#141413]"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className={`${activeTab?.flush ? 'p-0' : 'p-4'} bg-white flex-1`}>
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
  <div className="py-5 px-4 bg-[#FAFAF9] border border-[#E4E4E0] rounded flex flex-wrap items-center justify-between gap-3">
    <p className="text-xs text-[#575753]">{message}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 h-7 px-3 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-45 rounded transition-colors whitespace-nowrap shrink-0"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
