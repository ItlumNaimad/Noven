import { type Component, For, Show, createMemo, createSignal } from 'solid-js';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import CheckCircle2 from 'lucide-solid/icons/circle-check';
import FolderKanban from 'lucide-solid/icons/folder-kanban';
import GitCompare from 'lucide-solid/icons/git-compare';
import Layers from 'lucide-solid/icons/layers';
import Moon from 'lucide-solid/icons/moon';
import Palette from 'lucide-solid/icons/palette';
import PanelRight from 'lucide-solid/icons/panel-right';
import RefreshCw from 'lucide-solid/icons/refresh-cw';
import Settings from 'lucide-solid/icons/settings';
import Sparkles from 'lucide-solid/icons/sparkles';
import Sun from 'lucide-solid/icons/sun';
import Zap from 'lucide-solid/icons/zap';
import { THEMES } from '@noven/ui-tokens';
import { ideStore } from '../stores/ideStore';
import { editorStore } from '../stores/editorStore';
import type { SyncStatusState } from '../types/ide';
import { ThemePickerModal } from './ThemePickerModal';

export interface SyncPillPresentation {
  label: string;
  variant: 'online' | 'warn' | 'conflict';
  title: string;
}

export function formatSyncPill(sync: SyncStatusState): SyncPillPresentation {
  if (sync.conflict_count > 0 && sync.status === 'offline' && sync.outbox_count > 0) {
    return {
      label: `Offline (Outbox: ${sync.outbox_count}) • Conflicts: ${sync.conflict_count}`,
      variant: 'conflict',
      title: sync.last_error || 'Offline with pending outbox mutations and unresolved conflicts',
    };
  }
  if (sync.conflict_count > 0) {
    return {
      label: `Conflicts: ${sync.conflict_count}`,
      variant: 'conflict',
      title: `${sync.conflict_count} dual-sync conflict(s) require resolution in IDE-05`,
    };
  }
  if (sync.status === 'online') {
    return {
      label: sync.outbox_count > 0 ? `Synced (Outbox: ${sync.outbox_count})` : 'Synced',
      variant: 'online',
      title: sync.api_port
        ? `Connected to Noven App on 127.0.0.1:${sync.api_port}`
        : 'Connected to Noven App',
    };
  }
  if (sync.status === 'reconnecting') {
    return {
      label: 'Reconnecting...',
      variant: 'warn',
      title: 'Starting Noven App background service and replaying outbox...',
    };
  }
  return {
    label: `Offline (Outbox: ${sync.outbox_count})`,
    variant: 'warn',
    title: sync.last_error || 'Offline mode (Read-Only SQLite + local Outbox JSONL)',
  };
}

export const TitleBar: Component = () => {
  const [themePickerOpen, setThemePickerOpen] = createSignal(false);
  const syncView = createMemo(() => formatSyncPill(ideStore.syncState()));
  const activeTab = createMemo(() => editorStore.activeTab());

  const modeBadgeLabel = createMemo(() => {
    if (ideStore.mode() === 'welcome') return 'Catalyst';
    if (ideStore.mode() === 'lite') return 'Lite Mode';
    if (activeTab()?.kind === 'conflict') return 'IDE-05';
    return 'Full IDE';
  });

  const breadcrumbText = createMemo(() => {
    const mode = ideStore.mode();
    if (mode === 'welcome') return 'Select Workspace or Velocity';
    const tab = activeTab();
    if (tab && tab.path) {
      return `${ideStore.workspaceName()} / ${tab.path}`;
    }
    return ideStore.workspaceName();
  });

  const builtinThemeIds = ['dark', 'midnight', 'light'] as const;

  const isLightTheme = createMemo(() => ideStore.activeTheme() === 'light');

  const handleCycleBuiltinTheme = () => {
    const idx = builtinThemeIds.indexOf(ideStore.activeTheme() as (typeof builtinThemeIds)[number]);
    const next = builtinThemeIds[(idx + 1) % builtinThemeIds.length];
    void ideStore.applyThemeSelection(next);
  };

  return (
    <header class="ide-titlebar" data-testid="ide-titlebar">
      <div class="ide-titlebar-left">
        <button
          type="button"
          class="ide-titlebar-brand"
          onClick={() => ideStore.switchMode('welcome')}
          title="Return to Catalyst Welcome (IDE-01)"
        >
          <span class="ide-titlebar-logo" aria-hidden="true">
            <Sparkles size={14} />
          </span>
          <span class="ide-titlebar-name">Katalizator IDE</span>
        </button>

        <span
          class="ide-mode-chip"
          classList={{
            'ide-mode-chip--lite': ideStore.mode() === 'lite',
            'ide-mode-chip--full': ideStore.mode() === 'full',
            'ide-mode-chip--conflict': activeTab()?.kind === 'conflict',
          }}
        >
          <Show when={ideStore.mode() === 'lite'}>
            <Zap size={11} />
          </Show>
          <Show when={ideStore.mode() === 'full' && activeTab()?.kind !== 'conflict'}>
            <Layers size={11} />
          </Show>
          <Show when={activeTab()?.kind === 'conflict'}>
            <GitCompare size={11} />
          </Show>
          <span>{modeBadgeLabel()}</span>
        </span>

        <span class="ide-titlebar-breadcrumb" title={breadcrumbText()}>
          {breadcrumbText()}
        </span>
      </div>

      <div class="ide-titlebar-right">
        <button
          type="button"
          class="ide-pill ide-sync-pill"
          classList={{
            'ide-pill--online': syncView().variant === 'online',
            'ide-pill--warn': syncView().variant === 'warn',
            'ide-pill--conflict': syncView().variant === 'conflict',
          }}
          data-testid="sync-pill-titlebar"
          title={syncView().title}
          onClick={() => {
            if (ideStore.syncState().status !== 'online') {
              void ideStore.startAppAndFlush();
            } else {
              void ideStore.refreshContext();
            }
          }}
        >
          <Show when={syncView().variant === 'online'}>
            <CheckCircle2 size={12} />
          </Show>
          <Show when={syncView().variant === 'warn'}>
            <RefreshCw size={12} />
          </Show>
          <Show when={syncView().variant === 'conflict'}>
            <AlertTriangle size={12} />
          </Show>
          <span>{syncView().label}</span>
        </button>

        <div class="ide-theme-picker">
          <Palette size={12} />
          <select
            aria-label="Theme selector"
            data-testid="theme-selector"
            class="ide-theme-select"
            value={ideStore.activeTheme()}
            onChange={(e) => {
              const value = e.currentTarget.value;
              const custom = ideStore.availableThemes().find((t) => t.slug === value || t.id === value);
              void ideStore.applyThemeSelection(
                value,
                undefined,
                custom?.path ?? null,
                true
              );
            }}
          >
            <For each={builtinThemeIds}>
              {(id) => <option value={id}>{THEMES[id]?.name ?? id}</option>}
            </For>
            <For each={ideStore.availableThemes()}>
              {(t) => (
                <option value={t.slug}>
                  {t.name} (.nvtheme)
                </option>
              )}
            </For>
          </select>
        </div>

        <button
          type="button"
          class="ide-pill ide-titlebar-projects-btn"
          data-testid="open-project-manager-btn"
          onClick={() => ideStore.setProjectManagerOpen(true)}
          title="Manage / Create Projects"
          aria-label="Projects"
        >
          <FolderKanban size={13} />
          <span>Projects</span>
        </button>

        <button
          type="button"
          class="ide-titlebar-icon-btn"
          data-testid="open-ide-settings-btn"
          onClick={() => ideStore.setIdeSettingsOpen(true)}
          title="IDE Settings (Ctrl+,)"
          aria-label="IDE Settings"
        >
          <Settings size={14} />
        </button>

        <button
          type="button"
          class="ide-titlebar-icon-btn"
          data-testid="open-theme-picker-btn"
          onClick={() => setThemePickerOpen(true)}
          title="Open Theme Picker (.nvtheme)"
          aria-label="Open Theme Picker"
        >
          <Palette size={14} />
        </button>

        <button
          type="button"
          class="ide-titlebar-icon-btn"
          onClick={handleCycleBuiltinTheme}
          title="Cycle Dark / Midnight / Light theme"
          aria-label="Cycle theme"
        >
          <Show when={isLightTheme()} fallback={<Moon size={14} />}>
            <Sun size={14} />
          </Show>
        </button>

        <Show when={ideStore.mode() === 'full'}>
          <button
            type="button"
            class="ide-titlebar-icon-btn"
            classList={{ 'is-active': ideStore.showContextHud() }}
            data-testid="titlebar-toggle-hud"
            onClick={() => ideStore.setShowContextHud(!ideStore.showContextHud())}
            title="Toggle Noven Context HUD"
            aria-label="Toggle Noven Context HUD"
          >
            <PanelRight size={14} />
          </button>
        </Show>
      </div>

      <ThemePickerModal
        open={themePickerOpen()}
        activeThemeId={ideStore.activeTheme()}
        onClose={() => setThemePickerOpen(false)}
        onSelectTheme={(id, theme) => {
          void ideStore.applyThemeSelection(
            id,
            theme.ui_tokens['--accent'] ?? undefined,
            null,
            true,
            theme
          );
        }}
      />
    </header>
  );
};
