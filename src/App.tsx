import { lazy, Suspense } from 'solid-js';
import { DetachedTimerWindow } from './components/timer/DetachedTimerWindow';
import { getCurrentWindow } from '@tauri-apps/api/window';

const AppShell = lazy(() => import('./components/layout/AppShell').then((m) => ({ default: m.AppShell })));
const InAppTimerWidget = lazy(() =>
  import('./components/timer/InAppTimerWidget').then((m) => ({ default: m.InAppTimerWidget }))
);

function App() {
  let isTimerWindow = false;
  let timerType = 'pomodoro';
  let sprintId: string | null = null;

  // 1. Sprawdź stan wstrzyknięty przez initialization_script Tauri (natychmiastowy i najbardziej niezawodny)
  const injectedType = (window as any).__NOVEN_WINDOW_TYPE__;
  const injectedSprintId = (window as any).__NOVEN_SPRINT_ID__;
  const injectedLabel = (window as any).__NOVEN_WINDOW_LABEL__;
  if (injectedType) {
    isTimerWindow = true;
    timerType = injectedType;
  }
  if (injectedLabel && typeof injectedLabel === 'string' && injectedLabel.startsWith('timer-')) {
    isTimerWindow = true;
    timerType = injectedLabel.replace('timer-', '') || timerType;
  }
  if (injectedSprintId) {
    sprintId = injectedSprintId;
  }

  // 2. Sprawdź etykietę okna Tauri przez bezpieczne odczytanie __TAURI_INTERNALS__ lub getCurrentWindow()
  try {
    const internals = (window as any).__TAURI_INTERNALS__;
    const internalLabel =
      internals?.metadata?.currentWindow?.label || internals?.metadata?.currentWebview?.label;
    if (internalLabel && typeof internalLabel === 'string' && internalLabel.startsWith('timer-')) {
      isTimerWindow = true;
      timerType = internalLabel.replace('timer-', '') || timerType;
    }
  } catch {
    // ignoruj błąd
  }

  try {
    const curWin = getCurrentWindow();
    const label = curWin?.label || '';
    if (label && label.startsWith('timer-')) {
      isTimerWindow = true;
      timerType = label.replace('timer-', '') || timerType;
    }
  } catch {
    // Poza środowiskiem Tauri
  }

  // 3. Fallback na parametry URL (search i hash dla środowiska przeglądarkowego)
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('window') === 'timer') {
      isTimerWindow = true;
      timerType = urlParams.get('type') || timerType;
      sprintId = urlParams.get('sprintId') || sprintId;
    }

    if (!isTimerWindow && window.location.hash.includes('window=timer')) {
      const hashParams = new URLSearchParams(window.location.hash.split('?')[1] || '');
      if (hashParams.get('window') === 'timer') {
        isTimerWindow = true;
        timerType = hashParams.get('type') || timerType;
        sprintId = hashParams.get('sprintId') || sprintId;
      }
    }
  } catch {
    // ignoruj błąd
  }

  if (isTimerWindow) {
    return <DetachedTimerWindow type={timerType} sprintId={sprintId} />;
  }

  return (
    <Suspense fallback={<div style={{ width: '100vw', height: '100vh', background: '#131316' }} />}>
      <AppShell />
      <InAppTimerWidget />
    </Suspense>
  );
}

export default App;

