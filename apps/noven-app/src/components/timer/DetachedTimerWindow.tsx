import { type Component, createSignal, onMount, onCleanup, Show, createMemo } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Timer, Flame, Play, Pause, RotateCcw, Minus, X, GripHorizontal } from 'lucide-solid';
import type { Sprint } from '../../types/sprint';

import {
  pomodoroMode,
  pomodoroTimeLeft,
  isPomodoroRunning,
  startPomodoro,
  pausePomodoro,
  resetPomodoro,
  switchPomodoroMode,
  formatTime,
  closeTimerWindow,
  requestTimerSync,
  POMODORO_TIMES,
} from '../../stores/timerStore';
import '../../styles/timer.css';

interface DetachedTimerWindowProps {
  type: string; // 'pomodoro' | 'sprint'
  sprintId?: string | null;
}

export const DetachedTimerWindow: Component<DetachedTimerWindowProps> = (props) => {
  const isPomodoro = () => props.type === 'pomodoro';

  // Sprint Timer signals
  const [sprint, setSprint] = createSignal<Sprint | null>(null);
  const [now, setNow] = createSignal(new Date());

  let timerInterval: any = null;

  onMount(async () => {
    if (isPomodoro()) {
      requestTimerSync();
    } else {
      try {
        if (props.sprintId) {
          const found = await invoke<Sprint | null>('get_sprint', { sprintId: props.sprintId });
          if (found) setSprint(found);
        } else {
          const active = await invoke<Sprint | null>('get_active_sprint', { projectId: null });
          if (active) setSprint(active);
        }
      } catch (err) {
        console.error('Failed to load sprint for timer:', err);
      }

      timerInterval = setInterval(() => {
        setNow(new Date());
      }, 1000);
    }
  });

  onCleanup(() => {
    if (timerInterval) clearInterval(timerInterval);
  });

  const sprintTimeRemaining = createMemo(() => {
    const s = sprint();
    if (!s || !s.end_date) return null;

    const end = new Date(s.end_date);
    end.setHours(23, 59, 59, 999);
    const diff = end.getTime() - now().getTime();

    if (diff <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0, isEnded: true };

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((diff / (1000 * 60)) % 60);
    const seconds = Math.floor((diff / 1000) % 60);

    return { days, hours, minutes, seconds, isEnded: false };
  });

  const handleClose = async () => {
    try {
      await closeTimerWindow(props.type as 'pomodoro' | 'sprint');
    } catch {}
    try {
      await getCurrentWindow().hide();
    } catch {
      window.close();
    }
  };

  const handleMinimize = async () => {
    try {
      await getCurrentWindow().minimize();
    } catch (e) {
      console.error('Failed to minimize timer window:', e);
    }
  };

  const handleDragStart = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (e.button === 0 && target && !target.closest('button, select, input, a')) {
      e.preventDefault();
      void getCurrentWindow()
        .startDragging()
        .catch((err) => console.error('Failed to drag window:', err));
    }
  };

  const fullTitle = () => (isPomodoro() ? 'Noven Pomodoro' : (sprint()?.name || 'Zegar Sprintu'));

  const totalSec = () => POMODORO_TIMES[pomodoroMode()] || (25 * 60);
  const progressRatio = () => {
    const tot = totalSec();
    const rem = pomodoroTimeLeft();
    return Math.max(0, Math.min(1, (tot - rem) / tot));
  };

  const ringRadius = 44;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = () => ringCircumference * (1 - progressRatio());

  const modeColor = () => {
    if (pomodoroMode() === 'work') return '#f43f5e';
    if (pomodoroMode() === 'short_break') return '#10b981';
    return '#06b6d4';
  };

  return (
    <div class="timer-detached-container" onMouseDown={handleDragStart}>
      {/* Pasek Przeciągania Okna (Frameless Window Drag Region) */}
      <div class="timer-drag-header">
        <div class="timer-title">
          <span style={{ display: 'inline-flex', 'align-items': 'center', 'flex-shrink': 0, opacity: 0.65 }}>
            <GripHorizontal size={12} />
          </span>
          <span style={{ display: 'inline-flex', 'align-items': 'center', 'flex-shrink': 0 }}>
            {isPomodoro() ? <Timer size={14} color={modeColor()} /> : <Flame size={14} color="#f59e0b" />}
          </span>
          <span class="timer-title-text" title={fullTitle()}>{fullTitle()}</span>
        </div>
        <div class="timer-header-actions">
          <button
            class="timer-window-btn"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={handleMinimize}
            title="Minimalizuj okno"
          >
            <Minus size={12} />
          </button>
          <button
            class="timer-window-btn"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={handleClose}
            title="Zamknij okno"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div class="timer-body">
        <Show
          when={isPomodoro()}
          fallback={
            /* Widok Zegara Sprintu */
            <div style="display: flex; flex-direction: column; align-items: center; width: 100%;">
              <Show
                when={sprintTimeRemaining()}
                fallback={
                  <div style="font-size: 13px; color: #94a3b8; padding: 16px;">
                    Brak aktywnego sprintu
                  </div>
                }
              >
                {(rem) => (
                  <>
                    <Show
                      when={!rem().isEnded}
                      fallback={
                        <div style="font-size: 15px; font-weight: 700; color: #ef4444; margin: 12px 0;">
                          Sprint dobiegł końca!
                        </div>
                      }
                    >
                      <div class="timer-clock-digits" style="font-size: 26px;">
                        <span>{rem().days}d </span>
                        <span>{rem().hours.toString().padStart(2, '0')}:</span>
                        <span>{rem().minutes.toString().padStart(2, '0')}:</span>
                        <span>{rem().seconds.toString().padStart(2, '0')}</span>
                      </div>
                      <span style="font-size: 11px; color: #94a3b8; margin-top: 2px;">
                        do końca sprintu ({sprint()?.end_date})
                      </span>
                    </Show>
                  </>
                )}
              </Show>
            </div>
          }
        >
          {/* Widok Pomodoro */}
          <div class="timer-mode-pills">
            <button
              class={`timer-mode-pill ${pomodoroMode() === 'work' ? 'active' : ''}`}
              onClick={() => switchPomodoroMode('work')}
            >
              Praca (25m)
            </button>
            <button
              class={`timer-mode-pill ${pomodoroMode() === 'short_break' ? 'active' : ''}`}
              onClick={() => switchPomodoroMode('short_break')}
            >
              Krótka (5m)
            </button>
            <button
              class={`timer-mode-pill ${pomodoroMode() === 'long_break' ? 'active' : ''}`}
              onClick={() => switchPomodoroMode('long_break')}
            >
              Długa (15m)
            </button>
          </div>

          {/* Circular Progress Ring */}
          <div style={{ display: 'flex', 'justify-content': 'center', 'align-items': 'center', position: 'relative', margin: '4px 0' }}>
            <svg width="116" height="116" viewBox="0 0 116 116">
              <defs>
                <filter id="detachedTimerGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color={modeColor()} flood-opacity="0.5" />
                </filter>
              </defs>
              <circle
                cx="58"
                cy="58"
                r={ringRadius}
                fill="none"
                stroke="rgba(255, 255, 255, 0.08)"
                stroke-width="5"
              />
              <circle
                cx="58"
                cy="58"
                r={ringRadius}
                fill="none"
                stroke={modeColor()}
                stroke-width="5"
                stroke-linecap="round"
                stroke-dasharray={`${ringCircumference}`}
                stroke-dashoffset={`${strokeOffset()}`}
                transform="rotate(-90 58 58)"
                filter="url(#detachedTimerGlow)"
                style={{ transition: 'stroke-dashoffset 0.4s ease, stroke 0.3s ease' }}
              />
            </svg>

            <div
              style={{
                position: 'absolute',
                display: 'flex',
                'flex-direction': 'column',
                'align-items': 'center',
                'justify-content': 'center',
              }}
            >
              <span
                style={{
                  'font-family': 'var(--font-mono)',
                  'font-size': '24px',
                  'font-weight': 800,
                  color: '#ffffff',
                  'line-height': 1.1,
                  'text-shadow': `0 0 14px ${modeColor()}66`,
                }}
              >
                {formatTime(pomodoroTimeLeft())}
              </span>
              <span style={{ 'font-size': '10px', color: 'var(--text-muted)', 'margin-top': '2px', 'text-transform': 'uppercase' }}>
                {pomodoroMode() === 'work' ? 'Skupienie' : 'Przerwa'}
              </span>
            </div>
          </div>

          <div class="timer-controls">
            <Show
              when={isPomodoroRunning()}
              fallback={
                <button class="timer-ctrl-btn primary" onClick={startPomodoro} style={{ display: 'flex', 'align-items': 'center', gap: '5px' }}>
                  <Play size={12} fill="currentColor" />
                  <span>Start</span>
                </button>
              }
            >
              <button class="timer-ctrl-btn primary" onClick={pausePomodoro} style={{ display: 'flex', 'align-items': 'center', gap: '5px' }}>
                <Pause size={12} fill="currentColor" />
                <span>Pauza</span>
              </button>
            </Show>
            <button class="timer-ctrl-btn" onClick={resetPomodoro} title="Resetuj czas" style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          </div>
        </Show>
      </div>
    </div>
  );
};
