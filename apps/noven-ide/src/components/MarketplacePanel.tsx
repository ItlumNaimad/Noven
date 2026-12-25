import { type Component, For, Show, createMemo, createSignal } from 'solid-js';
import Check from 'lucide-solid/icons/check';
import Download from 'lucide-solid/icons/download';
import Package from 'lucide-solid/icons/package';
import Search from 'lucide-solid/icons/search';
import ShieldAlert from 'lucide-solid/icons/shield-alert';
import ShieldCheck from 'lucide-solid/icons/shield-check';
import ShieldQuestionMark from 'lucide-solid/icons/shield-question-mark';
import Upload from 'lucide-solid/icons/upload';

export type MarketplaceTrustLevel = 'verified' | 'community' | 'local_unverified';
export type MarketplaceCategory = 'theme' | 'language_pack' | 'extension' | 'snippet_pack';
export type MarketplaceCategoryFilter = 'all' | MarketplaceCategory;

export interface MarketplaceItem {
  id: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  category: MarketplaceCategory;
  trust_level: MarketplaceTrustLevel;
  downloads?: number;
  installed?: boolean;
}

export interface MarketplacePanelProps {
  items?: MarketplaceItem[];
  installedIds?: string[];
  onInstall?: (item: MarketplaceItem) => void | Promise<void>;
  onImportVsix?: (manifestJson?: string) => void | Promise<void>;
  onSearch?: (
    query: string,
    category: MarketplaceCategoryFilter
  ) => void | Promise<MarketplaceItem[] | void>;
}

const DEFAULT_CATALOG: MarketplaceItem[] = [
  {
    id: 'noven.pack.godot-csharp',
    name: 'Godot & C# Pack',
    publisher: 'Noven Team',
    version: '1.0.0',
    description: 'GDScript (tcp :6005) & C# toolchain support for Noven IDE',
    category: 'language_pack',
    trust_level: 'verified',
    downloads: 1420,
  },
  {
    id: 'noven.pack.cpp-cmake',
    name: 'C/C++ & CMake Pack',
    publisher: 'Noven Team',
    version: '1.0.0',
    description: 'clangd, lldb-dap, and compile_commands.json integration',
    category: 'language_pack',
    trust_level: 'verified',
    downloads: 980,
  },
  {
    id: 'noven.pack.go-devops',
    name: 'Go & DevOps Pack',
    publisher: 'Noven Team',
    version: '1.0.0',
    description: 'gopls, dlv dap, YAML schemas, and Dockerfile support',
    category: 'language_pack',
    trust_level: 'verified',
    downloads: 860,
  },
  {
    id: 'community.theme.obsidian-amber',
    name: 'Obsidian Amber Theme',
    publisher: 'community',
    version: '0.4.0',
    description: 'Declarative dark theme tuned for long NovumText sessions',
    category: 'theme',
    trust_level: 'community',
    downloads: 310,
  },
];

const CATEGORY_FILTERS: Array<{ id: MarketplaceCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'language_pack', label: 'Packs' },
  { id: 'theme', label: 'Themes' },
  { id: 'extension', label: 'Extensions' },
  { id: 'snippet_pack', label: 'Snippets' },
];

function trustLabel(level: MarketplaceTrustLevel): string {
  if (level === 'verified') return 'Verified';
  if (level === 'community') return 'Community';
  return 'local_unverified';
}

function categoryLabel(category: MarketplaceCategory): string {
  if (category === 'language_pack') return 'Language Pack';
  if (category === 'theme') return 'Theme';
  if (category === 'snippet_pack') return 'Snippets';
  return 'Extension';
}

export const MarketplacePanel: Component<MarketplacePanelProps> = (props) => {
  const [query, setQuery] = createSignal('');
  const [category, setCategory] = createSignal<MarketplaceCategoryFilter>('all');
  const [feedback, setFeedback] = createSignal<{ kind: 'ok' | 'error'; message: string } | null>(
    null
  );
  const [busyId, setBusyId] = createSignal<string | null>(null);
  const [importing, setImporting] = createSignal(false);

  const sourceItems = createMemo(() => props.items ?? DEFAULT_CATALOG);
  const installedSet = createMemo(() => new Set(props.installedIds ?? []));

  const filteredItems = createMemo(() => {
    const q = query().trim().toLowerCase();
    const cat = category();
    return sourceItems().filter((item) => {
      if (cat !== 'all' && item.category !== cat) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.publisher.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  });

  const emitSearch = (nextQuery: string, nextCategory: MarketplaceCategoryFilter) => {
    if (props.onSearch) {
      void props.onSearch(nextQuery, nextCategory);
    }
  };

  const handleInstall = async (item: MarketplaceItem) => {
    if (!props.onInstall) return;
    setBusyId(item.id);
    setFeedback(null);
    try {
      await props.onInstall(item);
      setFeedback({ kind: 'ok', message: `Installed ${item.name}` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleImportVsix = async () => {
    if (!props.onImportVsix) return;
    setImporting(true);
    setFeedback(null);
    try {
      await props.onImportVsix();
      setFeedback({ kind: 'ok', message: 'Declarative VSIX import requested.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <section
      class="marketplace-panel"
      data-testid="marketplace-panel"
      aria-label="Marketplace Panel"
    >
      <div class="explorer-head-row">
        <span
          class="explorer-ws-name"
          style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
        >
          <Package size={13} />
          <span>Marketplace</span>
        </span>
        <button
          type="button"
          class="marketplace-import-btn"
          data-testid="marketplace-import-vsix-btn"
          title="Import declarative .vsix manifest (themes/grammars only, no JS)"
          aria-label="Import declarative VSIX"
          disabled={importing()}
          onClick={() => void handleImportVsix()}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '4px',
            padding: '2px 7px',
            'border-radius': '4px',
            'font-size': '11px',
            border: '1px solid var(--border, #2a2a3a)',
            background: 'var(--bg-secondary, #1f1f22)',
            color: 'var(--text-primary, #e4e1e6)',
          }}
        >
          <Upload size={11} />
          <span>Import .vsix</span>
        </button>
      </div>

      <div
        class="marketplace-search-row"
        style={{
          display: 'flex',
          'align-items': 'center',
          gap: '6px',
          padding: '6px 8px',
          'border-bottom': '1px solid var(--border, #2a2a3a)',
        }}
      >
        <Search size={12} />
        <input
          type="search"
          class="marketplace-search-input"
          data-testid="marketplace-search-input"
          aria-label="Search marketplace"
          placeholder="Search themes, packs, extensions..."
          value={query()}
          onInput={(e) => {
            const next = e.currentTarget.value;
            setQuery(next);
            emitSearch(next, category());
          }}
          style={{
            flex: '1',
            'min-width': '0',
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: 'var(--text-primary, #e4e1e6)',
            'font-size': '12px',
          }}
        />
      </div>

      <div
        class="marketplace-filter-bar"
        role="group"
        aria-label="Filter marketplace by category"
        style={{
          display: 'flex',
          'flex-wrap': 'wrap',
          gap: '4px',
          padding: '6px 8px',
          'border-bottom': '1px solid var(--border, #2a2a3a)',
        }}
      >
        <For each={CATEGORY_FILTERS}>
          {(filterOption) => (
            <button
              type="button"
              class="problems-filter-btn"
              classList={{ 'is-active': category() === filterOption.id }}
              data-testid={`marketplace-filter-${filterOption.id}`}
              onClick={() => {
                setCategory(filterOption.id);
                emitSearch(query(), filterOption.id);
              }}
            >
              {filterOption.label}
            </button>
          )}
        </For>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div
            class={`marketplace-feedback marketplace-feedback--${msg().kind}`}
            data-testid="marketplace-feedback"
            style={{
              padding: '5px 8px',
              'font-size': '11px',
              color: msg().kind === 'error' ? '#fca5a5' : '#6ee7b7',
              'border-bottom': '1px solid var(--border, #2a2a3a)',
            }}
          >
            {msg().message}
          </div>
        )}
      </Show>

      <div class="explorer-tree-scroll" data-testid="marketplace-list">
        <Show
          when={filteredItems().length > 0}
          fallback={
            <div class="explorer-empty" data-testid="marketplace-empty">
              No packages match your search or category filter.
            </div>
          }
        >
          <For each={filteredItems()}>
            {(item) => {
              const isInstalled = () => Boolean(item.installed || installedSet().has(item.id));
              return (
                <article
                  class="marketplace-item-card"
                  data-testid="marketplace-item-card"
                  data-package-id={item.id}
                  style={{
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '4px',
                    padding: '8px',
                    'border-bottom': '1px solid var(--border, #2a2a3a)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      gap: '6px',
                    }}
                  >
                    <span
                      class="marketplace-item-name"
                      style={{ 'font-size': '12px', 'font-weight': '600' }}
                    >
                      {item.name}
                    </span>
                    <span
                      class={`marketplace-trust-badge marketplace-trust-badge--${item.trust_level}`}
                      data-testid="marketplace-trust-badge"
                      data-trust-level={item.trust_level}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '3px',
                        padding: '1px 5px',
                        'border-radius': '4px',
                        'font-size': '10px',
                        'font-family': 'var(--font-mono)',
                        border: '1px solid var(--border, #2a2a3a)',
                        color:
                          item.trust_level === 'verified'
                            ? '#34d399'
                            : item.trust_level === 'community'
                              ? '#fbbf24'
                              : '#94a3b8',
                      }}
                    >
                      <Show when={item.trust_level === 'verified'}>
                        <ShieldCheck size={10} />
                      </Show>
                      <Show when={item.trust_level === 'community'}>
                        <ShieldAlert size={10} />
                      </Show>
                      <Show when={item.trust_level === 'local_unverified'}>
                        <ShieldQuestionMark size={10} />
                      </Show>
                      <span>{trustLabel(item.trust_level)}</span>
                    </span>
                  </div>

                  <div
                    style={{
                      'font-size': '11px',
                      color: 'var(--text-secondary, #b0aeb8)',
                    }}
                  >
                    {item.description}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      gap: '6px',
                      'font-size': '10px',
                      color: 'var(--text-muted, #888692)',
                    }}
                  >
                    <span>
                      {item.publisher} • v{item.version} • {categoryLabel(item.category)}
                    </span>
                    <button
                      type="button"
                      class="marketplace-install-btn"
                      data-testid="marketplace-install-btn"
                      data-package-id={item.id}
                      disabled={isInstalled() || busyId() === item.id}
                      onClick={() => void handleInstall(item)}
                      style={{
                        display: 'inline-flex',
                        'align-items': 'center',
                        gap: '4px',
                        padding: '2px 7px',
                        'border-radius': '4px',
                        'font-size': '10px',
                        border: '1px solid var(--accent-border, var(--border, #2a2a3a))',
                        background: isInstalled()
                          ? 'transparent'
                          : 'var(--accent-subtle, rgba(99, 102, 241, 0.14))',
                        color: isInstalled() ? '#34d399' : 'var(--accent-hover, #a5b4fc)',
                      }}
                    >
                      <Show when={isInstalled()} fallback={<Download size={10} />}>
                        <Check size={10} />
                      </Show>
                      <span>{isInstalled() ? 'Installed' : 'Install'}</span>
                    </button>
                  </div>
                </article>
              );
            }}
          </For>
        </Show>
      </div>
    </section>
  );
};
