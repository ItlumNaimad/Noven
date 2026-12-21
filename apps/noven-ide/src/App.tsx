import { type Component, Show, onCleanup, onMount } from 'solid-js';
import { CatalystWelcome } from './components/CatalystWelcome';
import { FullWorkspaceShell } from './components/FullWorkspaceShell';
import { LiteWorkspaceShell } from './components/LiteWorkspaceShell';
import { TitleBar } from './components/TitleBar';
import { ideStore } from './stores/ideStore';

export const App: Component = () => {
  onMount(() => {
    void ideStore.initIdeBridge();
  });

  onCleanup(() => {
    ideStore.disposeIdeBridge();
  });

  return (
    <div class="ide-root">
      <TitleBar />

      <Show when={ideStore.mode() === 'welcome'}>
        <CatalystWelcome />
      </Show>

      <Show when={ideStore.mode() === 'lite'}>
        <LiteWorkspaceShell />
      </Show>

      <Show when={ideStore.mode() === 'full'}>
        <FullWorkspaceShell />
      </Show>
    </div>
  );
};

export default App;
