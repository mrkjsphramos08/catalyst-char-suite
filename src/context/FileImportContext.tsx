import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import {
  ColumnMapperModal,
  type ColumnMapperRequest,
} from '../components/ColumnMapperModal';
import { useToast } from '../components/ToastProvider';
import {
  extractSmartXYColumns,
  parseSmartTabularData,
  type CharacterizationModuleHint,
  type SmartParsedTable,
} from '../utils/smartParser';
import type { Point2D } from '../math/regression';

export interface SmartImportCallbacks {
  moduleHint?: CharacterizationModuleHint;
  xLabelHint?: string;
  yLabelHint?: string;
  onDataLoaded: (points: Point2D[], fileName: string, meta?: { table: SmartParsedTable; xHeader: string; yHeader: string }) => void;
  onError?: (message: string) => void;
}

export interface ModuleDropHandler {
  moduleId: CharacterizationModuleHint;
  label: string;
  xLabelHint: string;
  yLabelHint: string;
  onTabularData: (points: Point2D[], fileName: string) => void;
  onSpecialFile?: (rawText: string, fileName: string) => boolean;
}

interface FileImportContextValue {
  importTabularText: (rawText: string, fileName: string, callbacks: SmartImportCallbacks) => void;
  registerModuleDropHandler: (handler: ModuleDropHandler) => () => void;
  getModuleDropHandler: (moduleId: CharacterizationModuleHint) => ModuleDropHandler | undefined;
}

const FileImportContext = createContext<FileImportContextValue | null>(null);

export const FileImportProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mapperRequest, setMapperRequest] = useState<ColumnMapperRequest | null>(null);
  const handlersRef = useRef<Map<CharacterizationModuleHint, ModuleDropHandler>>(new Map());
  const { showToast } = useToast();

  const registerModuleDropHandler = useCallback((handler: ModuleDropHandler) => {
    handlersRef.current.set(handler.moduleId, handler);
    return () => {
      if (handlersRef.current.get(handler.moduleId) === handler) {
        handlersRef.current.delete(handler.moduleId);
      }
    };
  }, []);

  const getModuleDropHandler = useCallback((moduleId: CharacterizationModuleHint) => {
    return handlersRef.current.get(moduleId);
  }, []);

  const importTabularText = useCallback(
    (rawText: string, fileName: string, callbacks: SmartImportCallbacks) => {
      const parsed = parseSmartTabularData(rawText);
      if (!parsed.ok) {
        callbacks.onError?.(parsed.error);
        showToast({ message: `Could not parse ${fileName}`, detail: parsed.error, tone: 'error' });
        return;
      }

      const { table } = parsed;
      if (table.columnCount === 2) {
        const pts = extractSmartXYColumns(table, 0, 1);
        callbacks.onDataLoaded(pts, fileName, {
          table,
          xHeader: table.headers[0] ?? 'Column 1',
          yHeader: table.headers[1] ?? 'Column 2',
        });
        const skipInfo =
          table.skippedHeaderLines > 0
            ? ` · skipped ${table.skippedHeaderLines} header ${table.skippedHeaderLines === 1 ? 'line' : 'lines'}`
            : '';
        showToast({
          message: `Loaded ${fileName}`,
          detail: `${pts.length.toLocaleString()} pts (${table.delimiterLabel}${skipInfo})`,
        });
        return;
      }

      // 3 or more numeric columns: open the Column Mapper modal
      setMapperRequest({
        fileName,
        rawText,
        initialTable: table,
        moduleHint: callbacks.moduleHint,
        xLabelHint: callbacks.xLabelHint,
        yLabelHint: callbacks.yLabelHint,
        onConfirm: ({ points, fileName: confirmedName, xHeader, yHeader, table: confirmedTable }) => {
          callbacks.onDataLoaded(points, confirmedName, {
            table: confirmedTable,
            xHeader,
            yHeader,
          });
          showToast({
            message: `Loaded ${confirmedName}`,
            detail: `${points.length.toLocaleString()} pts · ${xHeader} vs ${yHeader}`,
          });
        },
      });
    },
    [showToast]
  );

  return (
    <FileImportContext.Provider
      value={{
        importTabularText,
        registerModuleDropHandler,
        getModuleDropHandler,
      }}
    >
      {children}
      <ColumnMapperModal request={mapperRequest} onClose={() => setMapperRequest(null)} />
    </FileImportContext.Provider>
  );
};

export function useFileImport(): FileImportContextValue {
  const ctx = useContext(FileImportContext);
  if (!ctx) {
    throw new Error('useFileImport must be used within a FileImportProvider');
  }
  return ctx;
}
