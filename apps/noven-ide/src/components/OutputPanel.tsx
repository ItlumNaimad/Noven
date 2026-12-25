import { type Component, For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import ArrowDownToLine from 'lucide-solid/icons/arrow-down-to-line';
import Play from 'lucide-solid/icons/play';
import Search from 'lucide-solid/icons/search';
import Trash from 'lucide-solid/icons/trash';
import { ideStore } from '../stores/ideStore';
import type { DapSessionConfig, LspSessionConfig } from '../types/ide';
import {
  DAP_PRESETS,
  LSP_PRESETS,
  OUTPUT_CHANNELS,
  buildDapSessionConfig,
  buildLspSessionConfig,
  filterOutputLogs,
  parseOutputLogEntry,
  type DapPreset,
  type LspPreset,
  type OutputChannel,
  type OutputLogEntry,
} from '../utils/lspDapPresets';

export interface OutputPanelProps {
  logs?: ReadonlyArray<OutputLogEntry | string>;
  workspacePath?: string | null;
  onClear?: () => void;
  onStartLspPreset?: (config: LspSessionConfig, preset: LspPreset) => void | Promise<unknown>;
  onStartDapPreset?: (config: DapSessionConfig, preset: DapPreset) => void | Promise<unknown>;
}

export const OutputPanel: Component<OutputPanelProps> = (props) => {
  let scrollContainerRef: HTMLDivElement | undefined;

  const [channel, setChannel] = createSignal<OutputChannel>('all');
  const [searchQuery, setSearchQuery] = createSignal('');
  const [autoScroll, setAutoScroll] = createSignal(true);
  const [clearedOffset, setClearedOffset] = createSignal(0);

  const rawEntries = createMemo<OutputLogEntry[]>(() => {
    const source = props.logs ?? ideStore.outputLogs();
    const effectiveOffset = clearedOffset() > source.length ? 0 : clearedOffset();
    return source
      .slice(effectiveOffset)
      .map((entry, idx) => (typeof entry === 'string' ? parseOutputLogEntry(entry, idx) : entry));
  });

  const channelCounts = createMemo(() => {
    const counts: Record<OutputChannel, number> = {
      all: 0,
      lsp: 0,
      dap: 0,
      bridge: 0,
      pty: 0,
    };
    for (const entry of rawEntries()) {
      counts.all += 1;
      counts[entry.channel] += 1;
    }
    return counts;
  });

  const filteredEntries = createMemo(() =>
    filterOutputLogs(rawEntries(), channel(), searchQuery())
  );

  createEffect(() => {
    const count = filteredEntries().length;
    if (autoScroll() && count >= 0 && scrollContainerRef) {
      scrollContainerRef.scrollTop = scrollContainerRef.scrollHeight;
    }
  });

  const handleClear = () => {
    if (props.onClear) {
      setClearedOffset(0);
      props.onClear();
      return;
    }
    const source = props.logs ?? ideStore.outputLogs();
    setClearedOffset(source.length);
  };

  const handleStartLspPreset = (preset: LspPreset) => {
    const ws = props.workspacePath ?? ideStore.workspacePath();
    const config = buildLspSessionConfig(preset, ws);
    if (props.onStartLspPreset) {
      void props.onStartLspPreset(config, preset);
      return;
    }
    void ideStore.startLspSession(config);
  };

  const handleStartDapPreset = (preset: DapPreset) => {
    const ws = props.workspacePath ?? ideStore.workspacePath();
    const config = buildDapSessionConfig(preset, ws);
    if (props.onStartDapPreset) {
      void props.onStartDapPreset(config, preset);
      return;
    }
    void ideStore.startDapSession(config);
  };

  return (
    <div
      class="bottom-pane output-panel-root"
      data-testid="output-panel"
      style={{ display: 'flex', 'flex-direction': 'column', height: '100%', overflow: 'hidden' }}
    >
      <div
        class="problems-filter-bar output-toolbar"
        role="group"
        aria-label="Filter output logs by channel"
        style={{
          display: 'flex',
          'flex-wrap': 'wrap',
          'align-items': 'center',
          'justify-content': 'space-between',
          gap: '8px',
        }}
      >
        <div
          class="output-channel-chips"
          style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}
        >
          <For each={OUTPUT_CHANNELS}>
            {(item) => (
              <button
                type="button"
                class="problems-filter-btn"
                classList={{ 'is-active': channel() === item.id }}
                data-testid={`output-filter-${item.id}`}
                aria-pressed={channel() === item.id}
                onClick={() => setChannel(item.id)}
              >
                {item.label} ({channelCounts()[item.id]})
              </button>
            )}
          </For>
        </div>

        <div
          class="output-toolbar-controls"
          style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}
        >
          <label
            class="output-search-wrap"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '4px',
              padding: '2px 6px',
              border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.12))',
              'border-radius': '4px',
            }}
          >
            <Search size={11} />
            <input
              type="text"
              class="output-search-input"
              data-testid="output-search-input"
              aria-label="Search output logs"
              placeholder="Filter output..."
              value={searchQuery()}
              onInput={(e) => setSearchQuery(e.currentTarget.value)}
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text-primary, inherit)',
                'font-size': '11px',
                width: '140px',
              }}
            />
          </label>

          <button
            type="button"
            class="problems-filter-btn"
            classList={{ 'is-active': autoScroll() }}
            data-testid="output-autoscroll-toggle"
            aria-pressed={autoScroll()}
            title="Toggle auto-scroll"
            onClick={() => setAutoScroll((prev) => !prev)}
          >
            <ArrowDownToLine size={11} />
            <span>Auto-scroll</span>
          </button>

          <button
            type="button"
            class="problems-filter-btn"
            data-testid="output-clear-btn"
            title="Clear output logs"
            onClick={handleClear}
          >
            <Trash size={11} />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <div
        class="output-presets-bar"
        role="group"
        aria-label="LSP and DAP 1-click preset launchers"
        style={{
          display: 'flex',
          'flex-wrap': 'wrap',
          'align-items': 'center',
          gap: '4px',
          padding: '4px 10px',
          'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
          'flex-shrink': '0',
        }}
      >
        <span
          class="output-presets-label"
          style={{ 'font-size': '10px', opacity: '0.7', 'margin-right': '2px' }}
        >
          LSP:
        </span>
        <For each={LSP_PRESETS}>
          {(preset) => (
            <button
              type="button"
              class="problems-filter-btn output-preset-chip"
              data-testid={`output-lsp-preset-${preset.id}`}
              title={preset.description}
              onClick={() => handleStartLspPreset(preset)}
            >
              <Play size={10} />
              <span>{preset.label}</span>
            </button>
          )}
        </For>

        <span
          class="output-presets-label"
          style={{ 'font-size': '10px', opacity: '0.7', 'margin-left': '6px', 'margin-right': '2px' }}
        >
          DAP:
        </span>
        <For each={DAP_PRESETS}>
          {(preset) => (
            <button
              type="button"
              class="problems-filter-btn output-preset-chip"
              data-testid={`output-dap-preset-${preset.id}`}
              title={preset.description}
              onClick={() => handleStartDapPreset(preset)}
            >
              <Play size={10} />
              <span>{preset.label}</span>
            </button>
          )}
        </For>
      </div>

      <div
        ref={scrollContainerRef}
        class="output-log-scroll bottom-pane--scroll"
        data-testid="output-log-list"
        style={{ flex: '1 1 auto', overflow: 'auto', padding: '6px 10px' }}
      >
        <Show
          when={filteredEntries().length > 0}
          fallback={
            <div class="bottom-empty">
              {rawEntries().length === 0
                ? 'Output channel initialized.'
                : 'No output entries match the active channel or search filter.'}
            </div>
          }
        >
          <For each={filteredEntries()}>
            {(entry) => (
              <div
                class={`output-log-line output-log-line--${entry.channel}`}
                data-testid="output-log-row"
                data-channel={entry.channel}
              >
                {entry.raw}
              </div>
            )}
          </For>
        </Show>
      </div>
    </div>
  );
};
