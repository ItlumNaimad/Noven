import { type Component, createSignal, Show, onMount, For } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  ExternalLink,
  Minus,
  Maximize2,
  X,
} from 'lucide-solid';
import type { Task } from '../../types/kanban';
import {
  pomodoroMode,
  pomodoroTimeLeft,
  isPomodoroRunning,
  startPomodoro,
  pausePomodoro,
  resetPomodoro,
  switchPomodoroMode,
  formatTime,
  popoutTimerWindow,
  isInAppTimerOpen,
  setIsInAppTimerOpen,
  selectedTaskId,
  setSelectedTaskId,
  POMODORO_TIMES,
} from '../../stores/timerStore';
import '../../styles/timer.css';

export const InAppTimerWidget: Component<{ sprintId?: string }> = () => {
  const [isMinimized, setIsMinimized] = createSignal(false);
  const [tasks, setTasks] = createSignal<Task[]>([]);

  // Pozycja przeciąganego okienka wewnątrz Noven
  const [position, setPosition] = createSignal<{ x: number; y: number }>({
    x: Math.max(20, window.innerWidth - 300),
    y: Math.max(20, window.innerHeight - 340),
  });

  let isDragging = false;
  let dragStartPos = { x: 0, y: 0 };
  let widgetStartPos = { x: 0, y: 0 };

  const handlePointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, select, input, option')) {
      return;
    }
    isDragging = true;
    dragStartPos = { x: e.clientX, y: e.clientY };
    widgetStartPos = { ...position() };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartPos.x;
    const dy = e.clientY - dragStartPos.y;

    const newX = Math.min(Math.max(10, widgetStartPos.x + dx), window.innerWidth - 60);
    const newY = Math.min(Math.max(10, widgetStartPos.y + dy), window.innerHeight - 50);

    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (isDragging) {
      isDragging = false;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const loadTasks = async () => {
    try {
      const all = await invoke<Task[]>('list_all_tasks');
      setTasks((all || []).filter((t) => !t.completed_at));
    } catch {
      // Bez błędu
    }
  };

  onMount(() => {
    loadTasks();
  });

  const selectedTask = () => tasks().find((t) => t.id === selectedTaskId());

  const totalSec = () => POMODORO_TIMES[pomodoroMode()] || (25 * 60);
  const progressRatio = () => {
    const tot = totalSec();
    const rem = pomodoroTimeLeft();
    return Math.max(0, Math.min(1, (tot - rem) / tot));
  };

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeOffset = () => ringCircumference * (1 - progressRatio());

  const modeColor = () => {
    if (pomodoroMode() === 'work') return '#f43f5e';
    if (pomodoroMode() === 'short_break') return '#10b981';
    return '#06b6d4';
  };

  return (
    <>
      <Show when={isInAppTimerOpen()}>
        <div
          style={{
            position: 'fixed',
            left: `${position().x}px`,
            top: `${position().y}px`,
            'z-index': 500,
            transition: isDragging ? 'none' : 'box-shadow 0.15s ease',
          }}
        >
          <Show
            when={!isMinimized()}
            fallback={
              /* Zminimalizowana pigułka Pomodoro */
              <div
                style={{
                  background: 'var(--surface-elevated, var(--bg-secondary))',
                  border: isPomodoroRunning() ? `1px solid ${modeColor()}` : '1px solid var(--border-subtle)',
                  'border-radius': '24px',
                  padding: '6px 14px',
                  display: 'flex',
                  'align-items': 'center',
                  gap: '8px',
                  'box-shadow': 'var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.35))',
                  cursor: 'grab',
                  'user-select': 'none',
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDblClick={() => setIsMinimized(false)}
              >
                <span title={selectedTask() ? `Zadanie: ${selectedTask()?.title}` : 'Zminimalizowany Pomodoro'} style={{ display: 'inline-flex', 'align-items': 'center' }}>
                  <Timer size={14} color={modeColor()} />
                </span>
                <span style={{ 'font-family': 'var(--font-mono)', 'font-size': '13px', 'font-weight': 700, color: 'var(--text-primary)' }}>
                  {formatTime(pomodoroTimeLeft())}
                </span>

                <Show
                  when={isPomodoroRunning()}
                  fallback={
                    <button
                      class="btn btn-primary"
                      style={{ padding: '3px 8px', 'font-size': '11px', 'border-radius': '12px', display: 'flex', 'align-items': 'center' }}
                      onClick={startPomodoro}
                      title="Wznów odliczanie"
                    >
                      <Play size={11} fill="currentColor" />
                    </button>
                  }
                >
                  <button
                    class="btn btn-primary"
                    style={{ padding: '3px 8px', 'font-size': '11px', 'border-radius': '12px', display: 'flex', 'align-items': 'center' }}
                    onClick={pausePomodoro}
                    title="Wstrzymaj"
                  >
                    <Pause size={11} fill="currentColor" />
                  </button>
                </Show>

                <button
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    display: 'flex',
                    'align-items': 'center',
                    padding: '2px',
                  }}
                  onClick={() => setIsMinimized(false)}
                  title="Rozwiń widget Pomodoro"
                >
                  <Maximize2 size={12} />
                </button>
              </div>
            }
          >
            {/* Pełny Widget Pomodoro (przesuwalny wewnątrz okna Noven) */}
            <div
              style={{
                background: 'var(--surface-elevated, var(--bg-secondary))',
                border: '1px solid var(--border-subtle)',
                'border-radius': '14px',
                padding: '12px 14px',
                'box-shadow': 'var(--shadow-lg, 0 16px 36px -4px rgba(0, 0, 0, 0.45))',
                width: '286px',
                display: 'flex',
                'flex-direction': 'column',
                gap: '10px',
                'user-select': 'none',
              }}
            >
              {/* Pasek przeciągania wewnątrz aplikacji */}
              <div
                style={{
                  display: 'flex',
                  'justify-content': 'space-between',
                  'align-items': 'center',
                  cursor: 'grab',
                  padding: '2px 0 6px 0',
                  'border-bottom': '1px solid var(--border-subtle, rgba(255, 255, 255, 0.08))',
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDblClick={() => setIsMinimized(true)}
              >
                <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                  <span style={{ color: 'var(--text-muted)', 'font-size': '12px' }}>⋮⋮</span>
                  <span style={{ 'font-size': '11px', 'font-weight': 700, color: 'var(--text-secondary)', 'text-transform': 'uppercase', 'letter-spacing': '0.5px', display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
                    <Timer size={13} color={modeColor()} />
                    <span>Pomodoro Focus</span>
                  </span>
                </div>

                <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }}>
                  <button
                    class="btn btn-secondary"
                    style={{ padding: '3px 6px', 'font-size': '10px', display: 'flex', 'align-items': 'center', gap: '4px' }}
                    onClick={() => popoutTimerWindow('pomodoro')}
                    title="Odczep jako pływające okno na pulpit"
                  >
                    <ExternalLink size={10} />
                    <span>Pulpit</span>
                  </button>
                  <button
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px 4px', display: 'flex', 'align-items': 'center' }}
                    onClick={() => setIsMinimized(true)}
                    title="Minimalizuj do pigułki"
                  >
                    <Minus size={13} />
                  </button>
                  <button
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '2px 4px', display: 'flex', 'align-items': 'center' }}
                    onClick={() => setIsInAppTimerOpen(false)}
                    title="Ukryj widget"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>

              {/* Wybór zadania do skupienia */}
              <div style={{ display: 'flex', 'flex-direction': 'column', gap: '2px' }}>
                <span style={{ 'font-size': '10px', color: 'var(--text-muted)' }}>Zadanie do skupienia (auto-księgowanie czasu):</span>
                <select
                  style={{
                    background: 'var(--bg-tertiary, #1e293b)',
                    border: '1px solid var(--border, #334155)',
                    color: 'var(--text-primary)',
                    'border-radius': '6px',
                    padding: '4px 8px',
                    'font-size': '11px',
                    outline: 'none',
                    width: '100%',
                  }}
                  value={selectedTaskId()}
                  onChange={(e) => setSelectedTaskId(e.currentTarget.value)}
                >
                  <option value="">-- Dowolne skupienie --</option>
                  <For each={tasks()}>
                    {(t) => (
                      <option value={t.id}>
                        #{t.short_id || t.id.slice(0, 4)}: {t.title}
                      </option>
                    )}
                  </For>
                </select>
              </div>

              {/* Pigułki trybów */}
              <div class="timer-mode-pills" style={{ 'justify-content': 'center', margin: '0' }}>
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

              {/* Circular Progress Ring z cyframi w centrum */}
              <div style={{ display: 'flex', 'justify-content': 'center', 'align-items': 'center', position: 'relative', margin: '4px 0' }}>
                <svg width="124" height="124" viewBox="0 0 124 124">
                  <defs>
                    <filter id="timerGlow" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0" stdDeviation="3" flood-color={modeColor()} flood-opacity="0.5" />
                    </filter>
                  </defs>
                  {/* Track ring */}
                  <circle
                    cx="62"
                    cy="62"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--border-subtle)"
                    stroke-width="5"
                  />
                  {/* Active progress ring */}
                  <circle
                    cx="62"
                    cy="62"
                    r={ringRadius}
                    fill="none"
                    stroke={modeColor()}
                    stroke-width="5"
                    stroke-linecap="round"
                    stroke-dasharray={`${ringCircumference}`}
                    stroke-dashoffset={`${strokeOffset()}`}
                    transform="rotate(-90 62 62)"
                    filter="url(#timerGlow)"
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
                      'font-size': '26px',
                      'font-weight': 800,
                      color: 'var(--text-primary)',
                      'line-height': 1.1,
                      'text-shadow': `0 0 14px ${modeColor()}44`,
                    }}
                  >
                    {formatTime(pomodoroTimeLeft())}
                  </span>
                  <span style={{ 'font-size': '10px', color: 'var(--text-muted)', 'margin-top': '2px', 'text-transform': 'uppercase' }}>
                    {pomodoroMode() === 'work' ? 'Skupienie' : 'Przerwa'}
                  </span>
                </div>
              </div>

              {/* Przyciski akcji */}
              <div style={{ display: 'flex', 'justify-content': 'center', gap: '8px' }}>
                <Show
                  when={isPomodoroRunning()}
                  fallback={
                    <button
                      class="btn btn-primary"
                      style={{ padding: '6px 16px', 'font-size': '12px', 'font-weight': 600, display: 'flex', 'align-items': 'center', gap: '6px' }}
                      onClick={startPomodoro}
                    >
                      <Play size={13} fill="currentColor" />
                      <span>Start</span>
                    </button>
                  }
                >
                  <button
                    class="btn btn-primary"
                    style={{ padding: '6px 16px', 'font-size': '12px', 'font-weight': 600, display: 'flex', 'align-items': 'center', gap: '6px' }}
                    onClick={pausePomodoro}
                  >
                    <Pause size={13} fill="currentColor" />
                    <span>Pauza</span>
                  </button>
                </Show>

                <button
                  class="btn btn-secondary"
                  style={{ padding: '6px 12px', 'font-size': '12px', display: 'flex', 'align-items': 'center', gap: '5px' }}
                  onClick={resetPomodoro}
                  title="Resetuj czas"
                >
                  <RotateCcw size={12} />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </Show>
        </div>
      </Show>

      {/* Przycisk ponownego otwarcia gdy widget jest całkowicie ukryty */}
      <Show when={!isInAppTimerOpen()}>
        <button
          style={{
            position: 'fixed',
            bottom: '44px',
            right: '20px',
            'z-index': 500,
            background: isPomodoroRunning() ? 'var(--accent, #6366f1)' : 'var(--surface-elevated, var(--bg-tertiary))',
            color: isPomodoroRunning() ? '#ffffff' : 'var(--text-primary)',
            border: '1px solid var(--border-subtle)',
            'border-radius': '20px',
            padding: '6px 14px',
            'font-size': '12px',
            'font-weight': 600,
            cursor: 'pointer',
            display: 'flex',
            'align-items': 'center',
            gap: '6px',
            'box-shadow': 'var(--shadow-md, 0 4px 14px rgba(0, 0, 0, 0.25))',
          }}
          onClick={() => {
            setIsInAppTimerOpen(true);
            setIsMinimized(false);
          }}
          title="Przywróć zegar Pomodoro"
        >
          <Timer size={14} color={modeColor()} />
          <span>{formatTime(pomodoroTimeLeft())}</span>
        </button>
      </Show>
    </>
  );
};
