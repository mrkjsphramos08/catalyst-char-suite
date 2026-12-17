import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export type CommandCategory = 'Modules' | 'Presets' | 'Actions';

export interface CommandPaletteItem {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
}

function fuzzyScore(query: string, item: CommandPaletteItem): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const hay = `${item.title} ${item.subtitle ?? ''} ${item.keywords ?? ''} ${item.category}`.toLowerCase();
  const titleLower = item.title.toLowerCase();

  if (titleLower === q) return 1000;
  if (titleLower.startsWith(q)) return 800;
  if (titleLower.includes(q)) return 600;
  if (hay.includes(q)) return 400;

  // Multi-word token match
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => hay.includes(t))) {
    return 350;
  }

  // Ordered subsequence fuzzy match
  let qi = 0;
  let consecutive = 0;
  let score = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) {
      qi++;
      consecutive++;
      score += 10 + consecutive * 3;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : 0;
}

const CATEGORY_ORDER: CommandCategory[] = ['Actions', 'Modules', 'Presets'];

export const CommandPalette: React.FC<CommandPaletteProps> = ({ isOpen, onClose, items }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap({
    containerRef: dialogRef,
    isOpen,
    onClose,
    initialFocusRef: inputRef,
  });

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    const scored = items
      .map((item) => ({ item, score: fuzzyScore(query, item) }))
      .filter((entry) => entry.score > 0);

    if (query.trim()) {
      scored.sort((a, b) => b.score - a.score);
      return scored.map((s) => s.item);
    }

    // Group in canonical order when query is empty
    const out: CommandPaletteItem[] = [];
    for (const cat of CATEGORY_ORDER) {
      for (const entry of scored) {
        if (entry.item.category === cat) out.push(entry.item);
      }
    }
    return out;
  }, [items, query]);

  useEffect(() => {
    setActiveIndex((prev) => {
      if (filteredItems.length === 0) return 0;
      return Math.max(0, Math.min(prev, filteredItems.length - 1));
    });
  }, [filteredItems.length]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-cmd-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  if (!isOpen) return null;

  const executeItem = (item: CommandPaletteItem | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    item.onSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(filteredItems[activeIndex]);
    }
  };

  // Group indices for subtle category headers when query is empty
  const showGroupHeaders = query.trim().length === 0;
  let lastCategory: CommandCategory | null = null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[11vh] px-4 bg-[var(--ink-primary)]/35 print:hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-palette-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        data-testid="command-palette-dialog"
        className="w-full max-w-[560px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-md)] shadow-[var(--shadow-popover)] overflow-hidden flex flex-col"
      >
        <h2 id="command-palette-title" className="sr-only">
          Command Palette
        </h2>

        {/* Search Input Header */}
        <div className="flex items-center gap-2 px-3 h-11 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          <Search className="w-4 h-4 text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to module, load preset, or run action…"
            aria-label="Search commands, modules, and presets"
            aria-autocomplete="list"
            aria-controls="command-palette-list"
            aria-activedescendant={
              filteredItems[activeIndex] ? `cmd-opt-${filteredItems[activeIndex].id}` : undefined
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[3px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette (Esc)"
            className="min-w-[24px] min-h-[24px] px-1.5 inline-flex items-center justify-center rounded-[3px] text-[11px] font-mono text-[var(--ink-muted)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:text-[var(--ink-primary)]"
          >
            <span>Esc</span>
          </button>
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          aria-label="Available commands"
          className="max-h-[380px] overflow-y-auto py-1.5"
        >
          {filteredItems.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
              No matching modules, presets, or actions for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const showHeader = showGroupHeaders && item.category !== lastCategory;
              lastCategory = item.category;
              const isSelected = idx === activeIndex;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] select-none">
                      {item.category}
                    </div>
                  )}
                  <button
                    id={`cmd-opt-${item.id}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={item.disabled}
                    data-cmd-index={idx}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => executeItem(item)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-3 transition-colors disabled:opacity-45 ${
                      isSelected
                        ? 'bg-[var(--bg-hover)] text-[var(--ink-primary)]'
                        : 'bg-transparent text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-medium truncate">{item.title}</span>
                        {!showGroupHeaders && (
                          <span className="text-[11px] font-mono text-[var(--ink-muted)] shrink-0">
                            {item.category}
                          </span>
                        )}
                      </div>
                      {item.subtitle && (
                        <div className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                    {item.shortcut && (
                      <kbd className="shrink-0 px-1.5 py-0.5 text-[11px] font-mono text-[var(--ink-secondary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[3px]">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hint */}
        <div className="px-3 py-1.5 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <span className="font-mono">↑↓ Navigate · Enter Select · Esc Close</span>
          <span className="font-mono tabular-nums">{filteredItems.length} commands</span>
        </div>
      </div>
    </div>
  );
};
