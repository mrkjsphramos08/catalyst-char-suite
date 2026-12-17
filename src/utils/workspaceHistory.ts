/**
 * Pure bounded Undo/Redo history manager for PhaseLab workspace state.
 * Keeps up to MAX_WORKSPACE_HISTORY entries and supports optional rapid-edit
 * coalescing (e.g. continuous slider drags or metadata typing) while keeping
 * discrete actions (preset switches, toggles, resets) as distinct steps.
 */

export const MAX_WORKSPACE_HISTORY = 50;
export const DEFAULT_COALESCE_MS = 400;

export interface WorkspaceHistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  lastGroupKey: string | null;
  lastPushAt: number;
}

export interface PushHistoryOptions {
  /** Optional grouping key for coalescing rapid edits within `coalesceMs`. */
  groupKey?: string | null;
  /** Coalescing window in milliseconds (default 400ms). Pass 0 to force a new entry. */
  coalesceMs?: number;
  /** Timestamp in ms (injectable for deterministic unit testing). */
  now?: number;
  /** Maximum past entries to retain (default 50). */
  maxEntries?: number;
}

export function createWorkspaceHistory<T>(initialPresent: T): WorkspaceHistoryState<T> {
  return {
    past: [],
    present: initialPresent,
    future: [],
    lastGroupKey: null,
    lastPushAt: 0,
  };
}

export function pushWorkspaceHistory<T>(
  history: WorkspaceHistoryState<T>,
  nextPresent: T,
  options: PushHistoryOptions = {},
): WorkspaceHistoryState<T> {
  if (Object.is(history.present, nextPresent)) {
    return history;
  }

  const now = options.now ?? Date.now();
  const groupKey = options.groupKey ?? null;
  const coalesceMs = options.coalesceMs ?? DEFAULT_COALESCE_MS;
  const maxEntries = options.maxEntries ?? MAX_WORKSPACE_HISTORY;

  const canCoalesce =
    groupKey !== null &&
    coalesceMs > 0 &&
    history.lastGroupKey === groupKey &&
    history.past.length > 0 &&
    now - history.lastPushAt <= coalesceMs;

  if (canCoalesce) {
    return {
      past: history.past,
      present: nextPresent,
      future: [],
      lastGroupKey: groupKey,
      lastPushAt: now,
    };
  }

  const nextPast =
    history.past.length >= maxEntries
      ? [...history.past.slice(history.past.length - maxEntries + 1), history.present]
      : [...history.past, history.present];

  return {
    past: nextPast,
    present: nextPresent,
    future: [],
    lastGroupKey: groupKey,
    lastPushAt: now,
  };
}

export function undoWorkspaceHistory<T>(
  history: WorkspaceHistoryState<T>,
): WorkspaceHistoryState<T> {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  const nextPast = history.past.slice(0, history.past.length - 1);
  return {
    past: nextPast,
    present: previous,
    future: [history.present, ...history.future].slice(0, MAX_WORKSPACE_HISTORY),
    lastGroupKey: null,
    lastPushAt: 0,
  };
}

export function redoWorkspaceHistory<T>(
  history: WorkspaceHistoryState<T>,
): WorkspaceHistoryState<T> {
  if (history.future.length === 0) return history;
  const [next, ...restFuture] = history.future;
  const nextPast =
    history.past.length >= MAX_WORKSPACE_HISTORY
      ? [...history.past.slice(history.past.length - MAX_WORKSPACE_HISTORY + 1), history.present]
      : [...history.past, history.present];
  return {
    past: nextPast,
    present: next,
    future: restFuture,
    lastGroupKey: null,
    lastPushAt: 0,
  };
}

export function canUndoWorkspace<T>(history: WorkspaceHistoryState<T>): boolean {
  return history.past.length > 0;
}

export function canRedoWorkspace<T>(history: WorkspaceHistoryState<T>): boolean {
  return history.future.length > 0;
}
