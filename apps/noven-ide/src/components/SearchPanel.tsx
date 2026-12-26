import {
  type Component,
  For,
  Show,
  createMemo,
  createSignal,
  onCleanup,
} from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import FileText from 'lucide-solid/icons/file-text';
import LoaderCircle from 'lucide-solid/icons/loader-circle';
import Search from 'lucide-solid/icons/search';
import X from 'lucide-solid/icons/x';
import { isTauriRuntime } from '../services/ideApi';

export interface WorkspaceSearchHit {
  file_path: string;
  rel_path: string;
  line: number;
  col: number;
  line_text: string;
  match_len: number;
}

export interface WorkspaceSearchResult {
  hits: WorkspaceSearchHit[];
  files_scanned: number;
  truncated: boolean;
}

export interface WorkspaceSearchParams {
  rootPath: string;
  query: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  extensionFilter: string | null;
  maxResults?: number;
}

export interface SearchHitGroup {
  rel_path: string;
  file_path: string;
  hits: WorkspaceSearchHit[];
}

export interface MatchSnippetParts {
  before: string;
  match: string;
  after: string;
}

export interface SearchPanelProps {
  rootPath?: string | null;
  onOpenHit: (filePath: string, line: number, col: number) => void;
  onSearch?: (params: WorkspaceSearchParams) => Promise<WorkspaceSearchResult>;
  initialResults?: WorkspaceSearchResult | null;
  initialQuery?: string;
  debounceMs?: number;
}

export function groupSearchHits(hits: WorkspaceSearchHit[]): SearchHitGroup[] {
  const byRel = new Map<string, SearchHitGroup>();
  for (const hit of hits) {
    let group = byRel.get(hit.rel_path);
    if (!group) {
      group = {
        rel_path: hit.rel_path,
        file_path: hit.file_path,
        hits: [],
      };
      byRel.set(hit.rel_path, group);
    }
    group.hits.push(hit);
  }
  return Array.from(byRel.values());
}

export function splitMatchSnippet(
  lineText: string,
  col: number,
  matchLen: number
): MatchSnippetParts {
  const chars = Array.from(lineText);
  if (chars.length === 0 || matchLen <= 0 || col < 1 || col > chars.length) {
    return { before: lineText, match: '', after: '' };
  }
  const start = col - 1;
  const end = Math.min(chars.length, start + matchLen);
  return {
    before: chars.slice(0, start).join(''),
    match: chars.slice(start, end).join(''),
    after: chars.slice(end).join(''),
  };
}

async function defaultInvokeSearch(
  params: WorkspaceSearchParams
): Promise<WorkspaceSearchResult> {
  if (!isTauriRuntime()) {
    return { hits: [], files_scanned: 0, truncated: false };
  }
  return await invoke<WorkspaceSearchResult>('search_workspace_files', {
    rootPath: params.rootPath,
    query: params.query,
    caseSensitive: params.caseSensitive,
    wholeWord: params.wholeWord,
    extensionFilter: params.extensionFilter,
    maxResults: params.maxResults ?? 200,
  });
}

export const SearchPanel: Component<SearchPanelProps> = (props) => {
  const [query, setQuery] = createSignal(props.initialQuery ?? '');
  const [caseSensitive, setCaseSensitive] = createSignal(false);
  const [wholeWord, setWholeWord] = createSignal(false);
  const [extensionFilter, setExtensionFilter] = createSignal('');
  const [result, setResult] = createSignal<WorkspaceSearchResult | null>(
    props.initialResults ?? null
  );
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = createSignal<Record<string, boolean>>({});

  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let requestSeq = 0;

  onCleanup(() => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
  });

  const groups = createMemo(() => groupSearchHits(result()?.hits ?? []));

  const runSearch = async (overrides?: {
    query?: string;
    caseSensitive?: boolean;
    wholeWord?: boolean;
    extensionFilter?: string;
  }) => {
    const q = overrides?.query ?? query();
    const root = props.rootPath?.trim() ?? '';
    if (!q || !root) {
      requestSeq += 1;
      setLoading(false);
      setError(null);
      if (!q) {
        setResult(null);
      }
      return;
    }

    const seq = ++requestSeq;
    setLoading(true);
    setError(null);

    const ext = (overrides?.extensionFilter ?? extensionFilter()).trim();
    const params: WorkspaceSearchParams = {
      rootPath: root,
      query: q,
      caseSensitive: overrides?.caseSensitive ?? caseSensitive(),
      wholeWord: overrides?.wholeWord ?? wholeWord(),
      extensionFilter: ext.length > 0 ? ext : null,
      maxResults: 200,
    };

    try {
      const searchFn = props.onSearch ?? defaultInvokeSearch;
      const res = await searchFn(params);
      if (seq !== requestSeq) return;
      setResult(res);
      setCollapsedGroups({});
    } catch (err) {
      if (seq !== requestSeq) return;
      setError(err instanceof Error ? err.message : String(err));
      setResult(null);
    } finally {
      if (seq === requestSeq) {
        setLoading(false);
      }
    }
  };

  const scheduleSearch = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
    const delay = props.debounceMs ?? 180;
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      void runSearch();
    }, delay);
  };

  const toggleGroup = (relPath: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [relPath]: !prev[relPath],
    }));
  };

  const handleToggleCase = () => {
    const next = !caseSensitive();
    setCaseSensitive(next);
    if (query() && props.rootPath) {
      void runSearch({ caseSensitive: next });
    }
  };

  const handleToggleWord = () => {
    const next = !wholeWord();
    setWholeWord(next);
    if (query() && props.rootPath) {
      void runSearch({ wholeWord: next });
    }
  };

  const handleClear = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
    requestSeq += 1;
    setQuery('');
    setResult(null);
    setError(null);
    setLoading(false);
  };

  return (
    <section
      class="workspace-search-panel"
      data-testid="workspace-search-panel"
      aria-label="Workspace Search"
      style={{
        display: 'flex',
        'flex-direction': 'column',
        height: '100%',
        'min-height': '0',
      }}
    >
      <div class="explorer-head-row">
        <span
          class="explorer-ws-name"
          style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
        >
          <Search size={13} />
          <span>Search</span>
        </span>
        <Show when={loading()}>
          <LoaderCircle
            size={12}
            data-testid="workspace-search-loading"
            style={{ color: 'var(--text-muted)' }}
          />
        </Show>
      </div>

      <div
        class="explorer-search-box"
        style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}
      >
        <div
          style={{
            position: 'relative',
            display: 'flex',
            'align-items': 'center',
            gap: '4px',
          }}
        >
          <input
            type="text"
            class="explorer-search-input"
            data-testid="workspace-search-input"
            value={query()}
            placeholder="Search workspace..."
            aria-label="Search query"
            style={{ 'padding-right': '78px' }}
            onInput={(e) => {
              const next = e.currentTarget.value;
              setQuery(next);
              if (!next) {
                handleClear();
                return;
              }
              scheduleSearch();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (debounceTimer !== undefined) {
                  clearTimeout(debounceTimer);
                }
                void runSearch();
              }
            }}
          />

          <div
            style={{
              position: 'absolute',
              right: '4px',
              display: 'inline-flex',
              'align-items': 'center',
              gap: '2px',
            }}
          >
            <Show when={query().length > 0}>
              <button
                type="button"
                data-testid="search-clear-btn"
                title="Clear search"
                aria-label="Clear search"
                onClick={handleClear}
                style={{
                  padding: '2px 3px',
                  'border-radius': '4px',
                  color: 'var(--text-muted)',
                  display: 'inline-flex',
                  'align-items': 'center',
                }}
              >
                <X size={12} />
              </button>
            </Show>

            <button
              type="button"
              data-testid="search-toggle-case"
              aria-pressed={caseSensitive()}
              title="Match Case"
              onClick={handleToggleCase}
              style={{
                padding: '2px 5px',
                'border-radius': '4px',
                'font-size': '11px',
                'font-family': 'var(--font-mono)',
                border: caseSensitive()
                  ? '1px solid var(--accent-border)'
                  : '1px solid transparent',
                background: caseSensitive() ? 'var(--accent-subtle)' : 'transparent',
                color: caseSensitive() ? 'var(--accent-hover)' : 'var(--text-muted)',
              }}
            >
              Aa
            </button>

            <button
              type="button"
              data-testid="search-toggle-word"
              aria-pressed={wholeWord()}
              title="Match Whole Word"
              onClick={handleToggleWord}
              style={{
                padding: '2px 5px',
                'border-radius': '4px',
                'font-size': '11px',
                'font-family': 'var(--font-mono)',
                border: wholeWord()
                  ? '1px solid var(--accent-border)'
                  : '1px solid transparent',
                background: wholeWord() ? 'var(--accent-subtle)' : 'transparent',
                color: wholeWord() ? 'var(--accent-hover)' : 'var(--text-muted)',
              }}
            >
              W
            </button>
          </div>
        </div>

        <input
          type="text"
          class="explorer-search-input"
          data-testid="workspace-search-ext"
          value={extensionFilter()}
          placeholder="Files to include (e.g. rs, ts, nvt)"
          aria-label="Extension filter"
          style={{ 'font-size': '11px', padding: '4px 8px' }}
          onInput={(e) => {
            setExtensionFilter(e.currentTarget.value);
            if (query() && props.rootPath) {
              scheduleSearch();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (debounceTimer !== undefined) {
                clearTimeout(debounceTimer);
              }
              void runSearch();
            }
          }}
        />

        <Show when={result()}>
          {(res) => (
            <div
              data-testid="workspace-search-summary"
              style={{
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'space-between',
                'font-size': '11px',
                'font-family': 'var(--font-mono)',
                color: 'var(--text-muted)',
              }}
            >
              <span>
                {res().hits.length} {res().hits.length === 1 ? 'hit' : 'hits'} in{' '}
                {groups().length} {groups().length === 1 ? 'file' : 'files'} ({res().files_scanned}{' '}
                scanned)
              </span>
              <Show when={res().truncated}>
                <span
                  data-testid="workspace-search-truncated"
                  style={{ color: 'var(--accent-hover)' }}
                >
                  truncated
                </span>
              </Show>
            </div>
          )}
        </Show>
      </div>

      <div class="explorer-tree-scroll" style={{ flex: '1', 'min-height': '0' }}>
        <Show when={error()}>
          {(msg) => (
            <div
              class="explorer-empty"
              data-testid="workspace-search-error"
              style={{ color: '#f87171' }}
            >
              {msg()}
            </div>
          )}
        </Show>

        <Show when={!error() && !props.rootPath && !result()}>
          <div class="explorer-empty">Open a workspace folder to search files.</div>
        </Show>

        <Show when={!error() && props.rootPath && !query() && !result()}>
          <div class="explorer-empty">Type to search across workspace files.</div>
        </Show>

        <Show when={!error() && result() && groups().length === 0 && !loading()}>
          <div class="explorer-empty" data-testid="workspace-search-empty">
            No matches found.
          </div>
        </Show>

        <For each={groups()}>
          {(group) => {
            const isCollapsed = () => Boolean(collapsedGroups()[group.rel_path]);
            return (
              <div
                data-testid="search-file-group"
                data-rel-path={group.rel_path}
                style={{ 'margin-bottom': '4px' }}
              >
                <button
                  type="button"
                  data-testid="search-file-group-header"
                  onClick={() => toggleGroup(group.rel_path)}
                  title={group.rel_path}
                  style={{
                    width: '100%',
                    display: 'flex',
                    'align-items': 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    'font-size': '12px',
                    color: 'var(--text-primary)',
                    'text-align': 'left',
                    background: 'var(--bg-secondary)',
                    'border-bottom': '1px solid var(--border)',
                  }}
                >
                  <Show when={isCollapsed()} fallback={<ChevronDown size={12} />}>
                    <ChevronRight size={12} />
                  </Show>
                  <FileText size={12} style={{ color: 'var(--text-muted)', 'flex-shrink': '0' }} />
                  <span
                    style={{
                      flex: '1',
                      overflow: 'hidden',
                      'text-overflow': 'ellipsis',
                      'white-space': 'nowrap',
                      'font-family': 'var(--font-mono)',
                      'font-size': '11px',
                    }}
                  >
                    {group.rel_path}
                  </span>
                  <span
                    style={{
                      'font-size': '10px',
                      'font-family': 'var(--font-mono)',
                      padding: '0 5px',
                      'border-radius': '999px',
                      background: 'var(--accent-subtle)',
                      color: 'var(--accent-hover)',
                      'flex-shrink': '0',
                    }}
                  >
                    {group.hits.length}
                  </span>
                </button>

                <Show when={!isCollapsed()}>
                  <div data-testid="search-file-group-hits">
                    <For each={group.hits}>
                      {(hit) => {
                        const snippet = () =>
                          splitMatchSnippet(hit.line_text, hit.col, hit.match_len);
                        return (
                          <button
                            type="button"
                            data-testid="search-hit-row"
                            onClick={() => props.onOpenHit(hit.file_path, hit.line, hit.col)}
                            title={`${hit.rel_path}:${hit.line}:${hit.col}`}
                            style={{
                              width: '100%',
                              display: 'flex',
                              'align-items': 'baseline',
                              gap: '6px',
                              padding: '4px 8px 4px 20px',
                              'text-align': 'left',
                              'font-size': '11px',
                              'font-family': 'var(--font-mono)',
                              color: 'var(--text-secondary)',
                              'border-bottom': '1px solid transparent',
                            }}
                          >
                            <span
                              style={{
                                color: 'var(--text-muted)',
                                'min-width': '26px',
                                'flex-shrink': '0',
                              }}
                            >
                              {hit.line}
                            </span>
                            <span
                              style={{
                                flex: '1',
                                overflow: 'hidden',
                                'text-overflow': 'ellipsis',
                                'white-space': 'nowrap',
                              }}
                            >
                              {snippet().before}
                              <Show when={snippet().match}>
                                <mark
                                  data-testid="search-hit-match"
                                  style={{
                                    background: 'var(--accent-subtle)',
                                    color: 'var(--accent-hover)',
                                    border: '1px solid var(--accent-border)',
                                    'border-radius': '2px',
                                    padding: '0 1px',
                                  }}
                                >
                                  {snippet().match}
                                </mark>
                              </Show>
                              {snippet().after}
                            </span>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </Show>
              </div>
            );
          }}
        </For>
      </div>
    </section>
  );
};
