import {
  type Component,
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';
import Command from 'lucide-solid/icons/command';
import CornerDownLeft from 'lucide-solid/icons/corner-down-left';
import FileCode from 'lucide-solid/icons/file-code';
import Gem from 'lucide-solid/icons/gem';
import Lock from 'lucide-solid/icons/lock';
import Search from 'lucide-solid/icons/search';
import type { WorkspaceTreeNode } from '../types/ide';
import {
  type FlatWorkspaceFile,
  filterAndRankItems,
  flattenWorkspaceFiles,
  fuzzyScore,
} from '../utils/fuzzySearch';

export type IdeCommandPaletteMode = 'commands' | 'files';

export interface IdeCommandItem {
  id: string;
  label: string;
  description?: string;
  category?: string;
  shortcut?: string;
  icon?: Component<{ size?: number | string; class?: string }>;
  keywords?: string[];
  action: () => void | Promise<void>;
}

export interface IdeCommandPaletteProps {
  open: boolean;
  mode: IdeCommandPaletteMode;
  commands: IdeCommandItem[];
  files: WorkspaceTreeNode[];
  onClose: () => void;
  onSelectFile: (file: FlatWorkspaceFile) => void | Promise<void>;
  onModeChange?: (mode: IdeCommandPaletteMode) => void;
}

type PaletteEntry =
  | { kind: 'command'; id: string; command: IdeCommandItem }
  | { kind: 'file'; id: string; file: FlatWorkspaceFile };

const LISTBOX_ID = 'ide-command-palette-listbox';

function fileSearchText(file: FlatWorkspaceFile): string {
  return file.relPath || file.name;
}

function rankCommands(query: string, commands: readonly IdeCommandItem[]): IdeCommandItem[] {
  const q = query.trim();
  if (!q) return [...commands];
  const qLower = q.toLowerCase();

  const scored: Array<{ command: IdeCommandItem; score: number; index: number }> = [];
  for (let i = 0; i < commands.length; i += 1) {
    const cmd = commands[i];
    const labelScore = fuzzyScore(q, cmd.label);
    const metaText = [cmd.category, ...(cmd.keywords ?? [])].filter(Boolean).join(' ');
    const metaScore = metaText ? fuzzyScore(q, metaText) : null;
    const descMatch = cmd.description?.toLowerCase().includes(qLower) ?? false;

    let best: number | null = null;
    if (labelScore !== null) best = labelScore + 20;
    if (metaScore !== null && (best === null || metaScore > best)) best = metaScore;
    if (descMatch && (best === null || 10 > best)) best = 10;

    if (best !== null) {
      scored.push({ command: cmd, score: best, index: i });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.command);
}

export const IdeCommandPalette: Component<IdeCommandPaletteProps> = (props) => {
  const [query, setQuery] = createSignal('');
  const [activeIndex, setActiveIndex] = createSignal(0);
  let inputRef: HTMLInputElement | undefined;
  let listRef: HTMLDivElement | undefined;

  const flatFiles = createMemo<FlatWorkspaceFile[]>(() => flattenWorkspaceFiles(props.files));

  const entries = createMemo<PaletteEntry[]>(() => {
    const q = query();
    if (props.mode === 'commands') {
      return rankCommands(q, props.commands).map((command) => ({
        kind: 'command' as const,
        id: `cmd:${command.id}`,
        command,
      }));
    }
    return filterAndRankItems(q, flatFiles(), fileSearchText).map((file) => ({
      kind: 'file' as const,
      id: `file:${file.path}`,
      file,
    }));
  });

  const activeEntry = createMemo<PaletteEntry | null>(() => {
    const list = entries();
    if (list.length === 0) return null;
    const idx = Math.min(Math.max(activeIndex(), 0), list.length - 1);
    return list[idx] ?? null;
  });

  const activeOptionDomId = createMemo(() => {
    const current = activeEntry();
    return current ? `ide-palette-opt-${activeIndex()}` : undefined;
  });

  const modeBadgeLabel = createMemo(() =>
    props.mode === 'commands' ? 'Commands' : 'Quick Open'
  );

  const placeholderText = createMemo(() =>
    props.mode === 'commands'
      ? 'Type a command to run...'
      : 'Search workspace files by name or path...'
  );

  // Reset state and focus input whenever the palette opens
  createEffect(() => {
    if (props.open) {
      setQuery('');
      setActiveIndex(0);
      queueMicrotask(() => {
        inputRef?.focus();
      });
    }
  });

  // Reset highlight index when mode or query changes
  createEffect(() => {
    void props.mode;
    void query();
    setActiveIndex(0);
  });

  // Keep active row scrolled into view
  createEffect(() => {
    const idx = activeIndex();
    if (!props.open || !listRef) return;
    const el = listRef.querySelector(`[data-option-index="${idx}"]`) as HTMLElement | null;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  });

  const executeEntry = (entry: PaletteEntry | null) => {
    if (!entry) return;
    if (entry.kind === 'command') {
      void entry.command.action();
    } else {
      void props.onSelectFile(entry.file);
    }
    props.onClose();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const list = entries();

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      props.onClose();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (list.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % list.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + list.length) % list.length);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (list.length === 0) return;
      executeEntry(activeEntry());
    }
  };

  const handleBackdropClick = (e: MouseEvent) => {
    if (e.target === e.currentTarget) {
      props.onClose();
    }
  };

  return (
    <Show when={props.open}>
      <div
        class="ide-palette-backdrop"
        data-testid="ide-command-palette-backdrop"
        onClick={handleBackdropClick}
        style={{
          position: 'fixed',
          inset: '0',
          'z-index': 'var(--z-palette, 1100)',
          display: 'flex',
          'align-items': 'flex-start',
          'justify-content': 'center',
          'padding-top': '12vh',
          background: 'var(--bg-overlay, rgba(0, 0, 0, 0.72))',
          'backdrop-filter': 'blur(4px)',
        }}
      >
        <div
          class="ide-palette-modal"
          data-testid="ide-command-palette"
          role="dialog"
          aria-modal="true"
          aria-label={props.mode === 'commands' ? 'Command Palette' : 'Quick Open Files'}
          onKeyDown={handleKeyDown}
          style={{
            width: 'min(620px, calc(100vw - 32px))',
            'max-height': 'min(480px, 72vh)',
            display: 'flex',
            'flex-direction': 'column',
            overflow: 'hidden',
            'border-radius': 'var(--radius-lg, 12px)',
            border: '1px solid var(--border, #2a2a3a)',
            background: 'var(--bg-secondary, #1f1f22)',
            color: 'var(--text-primary, #e4e1e6)',
            'box-shadow': 'var(--shadow-modal, 0 24px 64px rgba(0, 0, 0, 0.8))',
          }}
        >
          {/* Header: Search Input + Mode Badge */}
          <div
            class="ide-palette-header"
            style={{
              display: 'flex',
              'align-items': 'center',
              gap: '10px',
              padding: '12px 14px',
              'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
              background: 'var(--bg-tertiary, #252532)',
            }}
          >
            <span
              class="ide-palette-search-icon"
              aria-hidden="true"
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                color: 'var(--text-muted, #908fa0)',
                'flex-shrink': '0',
              }}
            >
              <Show when={props.mode === 'commands'} fallback={<Search size={15} />}>
                <Command size={15} />
              </Show>
            </span>

            <input
              ref={(el) => {
                inputRef = el;
              }}
              type="text"
              class="ide-palette-input"
              data-testid="ide-palette-input"
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls={LISTBOX_ID}
              aria-activedescendant={activeOptionDomId()}
              value={query()}
              onInput={(e) => setQuery(e.currentTarget.value)}
              placeholder={placeholderText()}
              spellcheck={false}
              autocomplete="off"
              style={{
                flex: '1',
                'min-width': '0',
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text-primary, #e4e1e6)',
                'font-size': '14px',
                'font-family': 'var(--font-ui, inherit)',
              }}
            />

            <button
              type="button"
              class="ide-palette-mode-badge"
              data-testid="ide-palette-mode-badge"
              title={
                props.onModeChange
                  ? `Switch to ${props.mode === 'commands' ? 'Quick Open' : 'Commands'}`
                  : modeBadgeLabel()
              }
              onClick={() => {
                if (props.onModeChange) {
                  props.onModeChange(props.mode === 'commands' ? 'files' : 'commands');
                  inputRef?.focus();
                }
              }}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '4px',
                padding: '2px 8px',
                'border-radius': 'var(--radius-sm, 4px)',
                border: '1px solid var(--accent-border, rgba(99, 102, 241, 0.38))',
                background: 'var(--accent-subtle, rgba(99, 102, 241, 0.15))',
                color: 'var(--accent-hover, #818cf8)',
                'font-size': '11px',
                'font-weight': '600',
                'font-family': 'var(--font-mono, monospace)',
                'white-space': 'nowrap',
                cursor: props.onModeChange ? 'pointer' : 'default',
              }}
            >
              {modeBadgeLabel()}
            </button>
          </div>

          {/* Results List */}
          <div
            ref={(el) => {
              listRef = el;
            }}
            id={LISTBOX_ID}
            class="ide-palette-list"
            data-testid="ide-palette-list"
            role="listbox"
            style={{
              flex: '1',
              'overflow-y': 'auto',
              padding: '6px',
              display: 'flex',
              'flex-direction': 'column',
              gap: '2px',
            }}
          >
            <Show
              when={entries().length > 0}
              fallback={
                <div
                  class="ide-palette-empty"
                  data-testid="ide-palette-empty"
                  style={{
                    padding: '28px 16px',
                    'text-align': 'center',
                    'font-size': '13px',
                    color: 'var(--text-muted, #908fa0)',
                  }}
                >
                  {props.mode === 'commands'
                    ? 'No matching commands found.'
                    : 'No matching workspace files found.'}
                </div>
              }
            >
              <For each={entries()}>
                {(entry, idx) => {
                  const isActive = () => idx() === activeIndex();
                  return (
                    <button
                      type="button"
                      id={`ide-palette-opt-${idx()}`}
                      role="option"
                      aria-selected={isActive()}
                      data-testid="ide-palette-item"
                      data-option-index={idx()}
                      data-item-id={entry.id}
                      data-active={isActive() ? 'true' : 'false'}
                      class="ide-palette-item"
                      classList={{ 'is-active': isActive() }}
                      onMouseEnter={() => setActiveIndex(idx())}
                      onClick={() => executeEntry(entry)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        gap: '10px',
                        padding: '8px 10px',
                        'border-radius': 'var(--radius-md, 8px)',
                        border: isActive()
                          ? '1px solid var(--accent-border, rgba(99, 102, 241, 0.38))'
                          : '1px solid transparent',
                        background: isActive()
                          ? 'var(--accent-subtle, rgba(99, 102, 241, 0.15))'
                          : 'transparent',
                        color: 'var(--text-primary, #e4e1e6)',
                        'text-align': 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <Show when={entry.kind === 'command'}>
                        {(() => {
                          const cmd = (entry as Extract<PaletteEntry, { kind: 'command' }>).command;
                          const IconComp = cmd.icon ?? Command;
                          return (
                            <>
                              <span
                                class="ide-palette-item-left"
                                style={{
                                  display: 'flex',
                                  'align-items': 'center',
                                  gap: '9px',
                                  'min-width': '0',
                                  flex: '1',
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    color: isActive()
                                      ? 'var(--accent-hover, #818cf8)'
                                      : 'var(--text-muted, #908fa0)',
                                    'flex-shrink': '0',
                                  }}
                                >
                                  <IconComp size={14} />
                                </span>
                                <span
                                  style={{
                                    display: 'flex',
                                    'flex-direction': 'column',
                                    'min-width': '0',
                                    gap: '1px',
                                  }}
                                >
                                  <span
                                    class="ide-palette-item-label"
                                    style={{
                                      'font-size': '13px',
                                      'font-weight': '500',
                                      'white-space': 'nowrap',
                                      overflow: 'hidden',
                                      'text-overflow': 'ellipsis',
                                    }}
                                  >
                                    {cmd.label}
                                  </span>
                                  <Show when={cmd.description}>
                                    <span
                                      class="ide-palette-item-desc"
                                      style={{
                                        'font-size': '11px',
                                        color: 'var(--text-muted, #908fa0)',
                                        'white-space': 'nowrap',
                                        overflow: 'hidden',
                                        'text-overflow': 'ellipsis',
                                      }}
                                    >
                                      {cmd.description}
                                    </span>
                                  </Show>
                                </span>
                              </span>

                              <Show when={cmd.shortcut}>
                                <kbd
                                  class="ide-palette-shortcut"
                                  data-testid="ide-palette-shortcut"
                                  style={{
                                    padding: '2px 6px',
                                    'border-radius': 'var(--radius-sm, 4px)',
                                    border: '1px solid var(--border, #2a2a3a)',
                                    background: 'var(--bg-primary, #131316)',
                                    color: 'var(--text-secondary, #c7c4d7)',
                                    'font-size': '10px',
                                    'font-family': 'var(--font-mono, monospace)',
                                    'white-space': 'nowrap',
                                    'flex-shrink': '0',
                                  }}
                                >
                                  {cmd.shortcut}
                                </kbd>
                              </Show>
                            </>
                          );
                        })()}
                      </Show>

                      <Show when={entry.kind === 'file'}>
                        {(() => {
                          const file = (entry as Extract<PaletteEntry, { kind: 'file' }>).file;
                          return (
                            <>
                              <span
                                class="ide-palette-item-left"
                                style={{
                                  display: 'flex',
                                  'align-items': 'center',
                                  gap: '9px',
                                  'min-width': '0',
                                  flex: '1',
                                }}
                              >
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    color:
                                      file.extension === 'nvt'
                                        ? 'var(--accent-hover, #818cf8)'
                                        : 'var(--text-muted, #908fa0)',
                                    'flex-shrink': '0',
                                  }}
                                >
                                  <Show
                                    when={file.extension === 'nvt'}
                                    fallback={<FileCode size={14} />}
                                  >
                                    <Gem size={14} />
                                  </Show>
                                </span>
                                <span
                                  style={{
                                    display: 'flex',
                                    'flex-direction': 'column',
                                    'min-width': '0',
                                    gap: '1px',
                                  }}
                                >
                                  <span
                                    class="ide-palette-item-label"
                                    style={{
                                      'font-size': '13px',
                                      'font-weight': '500',
                                      'white-space': 'nowrap',
                                      overflow: 'hidden',
                                      'text-overflow': 'ellipsis',
                                    }}
                                  >
                                    {file.name}
                                  </span>
                                  <span
                                    class="ide-palette-item-desc"
                                    style={{
                                      'font-size': '11px',
                                      'font-family': 'var(--font-mono, monospace)',
                                      color: 'var(--text-muted, #908fa0)',
                                      'white-space': 'nowrap',
                                      overflow: 'hidden',
                                      'text-overflow': 'ellipsis',
                                    }}
                                  >
                                    {file.relPath}
                                  </span>
                                </span>
                              </span>

                              <Show when={file.lockedBy}>
                                <span
                                  class="ide-palette-lock-badge"
                                  data-testid="ide-palette-lock-badge"
                                  title={`Locked by ${file.lockedBy}`}
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '4px',
                                    padding: '2px 6px',
                                    'border-radius': 'var(--radius-sm, 4px)',
                                    border: '1px solid var(--border, #2a2a3a)',
                                    background: 'var(--warning-bg, rgba(245, 158, 11, 0.15))',
                                    color: 'var(--warning, #f59e0b)',
                                    'font-size': '10px',
                                    'font-family': 'var(--font-mono, monospace)',
                                    'white-space': 'nowrap',
                                    'flex-shrink': '0',
                                  }}
                                >
                                  <Lock size={10} />
                                  <span>{file.lockedBy}</span>
                                </span>
                              </Show>
                            </>
                          );
                        })()}
                      </Show>
                    </button>
                  );
                }}
              </For>
            </Show>
          </div>

          {/* Footer Hints */}
          <div
            class="ide-palette-footer"
            style={{
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'space-between',
              padding: '6px 14px',
              'border-top': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
              background: 'var(--bg-primary, #131316)',
              color: 'var(--text-muted, #908fa0)',
              'font-size': '11px',
              'font-family': 'var(--font-mono, monospace)',
            }}
          >
            <span>↑↓ Navigate</span>
            <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
              <CornerDownLeft size={11} />
              <span>Open</span>
            </span>
            <span>Esc Close</span>
          </div>
        </div>
      </div>
    </Show>
  );
};
