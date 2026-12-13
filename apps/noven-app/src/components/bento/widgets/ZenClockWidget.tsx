import { type Component, createSignal, onMount, onCleanup } from 'solid-js';
import { Sparkles, Columns3, ChevronUp, ChevronDown, X, Play, Pause, RotateCcw } from 'lucide-solid';

interface ZenClockWidgetProps {
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const ZenClockWidget: Component<ZenClockWidgetProps> = (props) => {
  const [time, setTime] = createSignal('');
  const [dateStr, setDateStr] = createSignal('');

  // Pomodoro focus timer
  const [pomodoroSeconds, setPomodoroSeconds] = createSignal(25 * 60);
  const [isRunning, setIsRunning] = createSignal(false);

  let clockInterval: number;
  let pomodoroInterval: number;

  onMount(() => {
    function updateClock() {
      const now = new Date();
      setTime(now.toTimeString().split(' ')[0]);
      setDateStr(
        now.toLocaleDateString('pl-PL', {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
        })
      );
    }
    updateClock();
    clockInterval = window.setInterval(updateClock, 1000);

    pomodoroInterval = window.setInterval(() => {
      if (isRunning()) {
        setPomodoroSeconds((sec) => {
          if (sec <= 1) {
            setIsRunning(false);
            return 25 * 60;
          }
          return sec - 1;
        });
      }
    }, 1000);
  });

  onCleanup(() => {
    clearInterval(clockInterval);
    clearInterval(pomodoroInterval);
  });

  const formatPomodoro = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const setPresetTimer = (minutes: number) => {
    setPomodoroSeconds(minutes * 60);
    setIsRunning(false);
  };

  return (
    <section
      class={`bento-card theme-indigo col-span-${props.colSpan || 6} row-span-${props.rowSpan || 1} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(99, 102, 241, 0.15)',
              border: '1px solid rgba(99, 102, 241, 0.35)',
              color: '#818cf8',
            }}
          >
            <Sparkles style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Zegar Zen & Focus HUD</span>
              <span class="bento-badge indigo">
                {isRunning() ? 'RUNNING' : 'FOCUS'}
              </span>
            </div>
            <div class="bento-header-subtitle">Czas & Tryb Skupienia</div>
          </div>
        </div>

        {/* Kontrolki Zarządzania Oknem */}
        <div class="bento-card-controls">
          <button
            class="bento-control-btn resize"
            onClick={(e) => {
              e.stopPropagation();
              props.onResize?.();
            }}
            title="Zmień szerokość (1/3 → 1/2 → Pełna)"
          >
            <Columns3 style={{ width: '13px', height: '13px' }} />
          </button>
          <button
            class="bento-control-btn collapse"
            onClick={(e) => {
              e.stopPropagation();
              props.onToggleCollapse?.();
            }}
            title={props.collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          >
            {props.collapsed ? (
              <ChevronDown style={{ width: '13px', height: '13px' }} />
            ) : (
              <ChevronUp style={{ width: '13px', height: '13px' }} />
            )}
          </button>
          <button
            class="bento-control-btn close"
            onClick={(e) => {
              e.stopPropagation();
              props.onClose?.();
            }}
            title="Ukryj panel"
          >
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        </div>
      </header>

      {/* 2. Ciało Karty: Zegar & Pomodoro */}
      <div class="bento-card-body" style={{ 'align-items': 'center', 'text-align': 'center' }}>
        <div style={{ 'margin-top': '4px' }}>
          <div
            style={{
              'font-size': '44px',
              'font-family': 'monospace',
              'font-weight': '900',
              'letter-spacing': '-0.03em',
              background: 'linear-gradient(135deg, #38bdf8 0%, #818cf8 50%, #fcd34d 100%)',
              '-webkit-background-clip': 'text',
              '-webkit-text-fill-color': 'transparent',
            }}
          >
            {time()}
          </div>
          <div class="bento-text-muted" style={{ 'text-transform': 'capitalize', 'margin-top': '2px' }}>
            {dateStr()} • Sesja Deep Work
          </div>
        </div>

        {/* Focus Timer Bar */}
        <div
          style={{
            display: 'flex',
            'align-items': 'center',
            gap: '12px',
            background: 'rgba(0, 0, 0, 0.45)',
            border: '1px solid rgba(255, 255, 255, 0.05)',
            'border-radius': '12px',
            padding: '8px 16px',
            'margin-top': '6px',
          }}
        >
          <span style={{ 'font-size': '18px', 'font-family': 'monospace', 'font-weight': '700', color: '#f1f5f9' }}>
            {formatPomodoro(pomodoroSeconds())}
          </span>
          <button
            onClick={() => setIsRunning(!isRunning())}
            class={`bento-action-btn ${isRunning() ? 'amber' : 'indigo'}`}
            style={{ padding: '4px 10px' }}
          >
            {isRunning() ? (
              <>
                <Pause style={{ width: '11px', height: '11px' }} /> Pauza
              </>
            ) : (
              <>
                <Play style={{ width: '11px', height: '11px' }} /> Start
              </>
            )}
          </button>
          <button
            onClick={() => {
              setIsRunning(false);
              setPomodoroSeconds(25 * 60);
            }}
            class="bento-control-btn"
            title="Resetuj do 25 min"
          >
            <RotateCcw style={{ width: '12px', height: '12px' }} />
          </button>

          <div style={{ display: 'flex', gap: '4px', 'margin-left': '6px' }}>
            <button
              onClick={() => setPresetTimer(25)}
              class="bento-badge indigo"
              style={{ cursor: 'pointer' }}
            >
              25m
            </button>
            <button
              onClick={() => setPresetTimer(5)}
              class="bento-badge cyan"
              style={{ cursor: 'pointer' }}
            >
              5m
            </button>
            <button
              onClick={() => setPresetTimer(50)}
              class="bento-badge amber"
              style={{ cursor: 'pointer' }}
            >
              50m
            </button>
          </div>
        </div>
      </div>

      {/* 3. Stopka */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">Noven AST Focus Protocol</span>
        <span style={{ 'font-size': '10px', color: '#818cf8', 'font-family': 'monospace' }}>
          Skrót: ⌥⌘Z
        </span>
      </footer>
    </section>
  );
};
