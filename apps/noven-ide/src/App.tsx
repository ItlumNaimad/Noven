import { type Component, Show, onCleanup, onMount } from 'solid-js';
import { CatalystWelcome } from './components/CatalystWelcome';
import { FullWorkspaceShell } from './components/FullWorkspaceShell';
import { IdeErrorBoundary } from './components/IdeErrorBoundary';
import { IdeSettingsModal } from './components/IdeSettingsModal';
import { LiteWorkspaceShell } from './components/LiteWorkspaceShell';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { TitleBar } from './components/TitleBar';
import { ideStore } from './stores/ideStore';

export const App: Component = () => {
  onMount(() => {
    void ideStore.initIdeBridge();
  });

  if (typeof window !== 'undefined') {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key;

      if (key === ',') {
        e.preventDefault();
        ideStore.setIdeSettingsOpen(!ideStore.ideSettingsOpen());
        return;
      }

      if (key === '=' || key === '+') {
        e.preventDefault();
        ideStore.setUiZoom(ideStore.uiZoom() + 0.1);
        return;
      }

      if (key === '-' || key === '_') {
        e.preventDefault();
        ideStore.setUiZoom(ideStore.uiZoom() - 0.1);
        return;
      }

      if (key === '0') {
        e.preventDefault();
        ideStore.setUiZoom(1.0);
      }
    };

    window.addEventListener('keydown', handleGlobalShortcuts);
    onCleanup(() => {
      window.removeEventListener('keydown', handleGlobalShortcuts);
    });
  }

  onCleanup(() => {
    ideStore.disposeIdeBridge();
  });

  return (
    <div class="ide-root" style={{ zoom: String(ideStore.uiZoom()) }}>
      <TitleBar />

      <IdeErrorBoundary onResetToWelcome={() => ideStore.switchMode('welcome')}>
        <Show when={ideStore.mode() === 'welcome'}>
          <CatalystWelcome />
        </Show>

        <Show when={ideStore.mode() === 'lite'}>
          <LiteWorkspaceShell />
        </Show>

        <Show when={ideStore.mode() === 'full'}>
          <FullWorkspaceShell />
        </Show>
      </IdeErrorBoundary>

      <IdeSettingsModal
        open={ideStore.ideSettingsOpen()}
        onClose={() => ideStore.setIdeSettingsOpen(false)}
      />

      <ProjectManagerModal
        open={ideStore.projectManagerOpen()}
        onClose={() => ideStore.setProjectManagerOpen(false)}
      />
    </div>
  );
};

export default App;
