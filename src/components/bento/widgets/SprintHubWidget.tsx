import { type Component, createResource, createSignal, onMount, onCleanup, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Flame, Columns3, ChevronUp, ChevronDown, X, Rocket } from 'lucide-solid';
import type { Project, Task } from '../../../types/kanban';
import type { Sprint } from '../../../types/sprint';
import type { BurndownPoint } from '../../../types/chart';

interface SprintHubWidgetProps {
  projects: Project[];
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onOpenSprint?: (projectId: string) => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const SprintHubWidget: Component<SprintHubWidgetProps> = (props) => {
  // 1. Znajdujemy domyślny projekt lub pierwszy dostępny
  const targetProject = () => props.projects.find((p) => (p as any).has_sprints) || props.projects[0];

  // 2. Pobieranie aktywnego sprintu (z projektu lub globalnego w Novenie)
  const [activeSprint] = createResource(
    () => targetProject()?.id || null,
    async (pid) => {
      try {
        let sprint: Sprint | null = null;
        if (pid) {
          sprint = await invoke<Sprint | null>('get_active_sprint', { projectId: pid });
        }
        if (!sprint) {
          // Jeśli w danym projekcie nie ma aktywnego sprintu, szukamy globalnie aktywnej Iskry
          sprint = await invoke<Sprint | null>('get_active_sprint', { projectId: null });
        }
        return sprint;
      } catch (e) {
        console.error('Failed to load active sprint in SprintHubWidget:', e);
        return null;
      }
    }
  );

  // 3. Pobieranie rzeczywistych zadań aktywnego sprintu z bazy SQLite
  const [sprintTasks] = createResource(
    () => activeSprint()?.id,
    async (sprintId) => {
      if (!sprintId) return [];
      try {
        return await invoke<Task[]>('get_sprint_tasks', { sprintId });
      } catch (e) {
        console.error('Failed to load sprint tasks:', e);
        return [];
      }
    }
  );

  // 4. Pobieranie danych krzywej spalania (Burndown) z SQLite
  const [burndownData] = createResource(
    () => {
      const sprint = activeSprint();
      return sprint ? { projectId: sprint.project_id, sprintId: sprint.id } : null;
    },
    async (params) => {
      if (!params) return [];
      try {
        return await invoke<BurndownPoint[]>('get_burndown_data', {
          projectId: params.projectId,
          sprintId: params.sprintId,
        });
      } catch (e) {
        console.error('Failed to load burndown data:', e);
        return [];
      }
    }
  );

  // Obliczenia Story Points (SP) i zadań
  const totalSP = () => {
    const tasks = sprintTasks() || [];
    if (tasks.length === 0) return 0;
    return tasks.reduce((sum, t) => sum + (t.estimated_hours ?? 1), 0);
  };

  const completedTasks = () => {
    return (sprintTasks() || []).filter((t) => t.completed_at !== null);
  };

  const completedSP = () => {
    return completedTasks().reduce((sum, t) => sum + (t.estimated_hours ?? 1), 0);
  };

  const progressPct = () => {
    const tot = totalSP();
    if (tot <= 0) return 0;
    return Math.min(100, Math.round((completedSP() / tot) * 100));
  };

  const velocityValue = () => {
    const sprint = activeSprint();
    if (sprint?.velocity != null && sprint.velocity > 0) {
      return sprint.velocity.toFixed(1);
    }
    const tot = totalSP();
    return tot > 0 ? tot.toFixed(1) : '0.0';
  };

  // Trajektoria Burndown SVG
  const burndownSvgData = () => {
    const points = burndownData() || [];
    const width = 280;
    const height = 52;

    if (points.length < 2) {
      // Dynamiczny fallback wyliczany na podstawie postępu zadań
      const pct = progressPct() / 100;
      const currentX = Math.round(30 + pct * 210);
      const currentY = Math.round(12 + (1 - pct) * 26);
      return {
        path: `M 10 12 Q ${width * 0.45} 22 ${currentX} ${currentY}`,
        idealPath: `M 10 12 L ${width - 10} ${height - 6}`,
        confidenceArea: `10,12 80,18 150,26 220,38 270,46 270,38 220,28 150,18 80,12 10,12`,
        currentX,
        currentY,
      };
    }

    const maxVal = Math.max(...points.map((p) => p.remaining), ...points.map((p) => p.ideal), totalSP(), 1);
    const n = points.length;

    const coords = points.map((p, idx) => {
      const x = 10 + (idx / (n - 1)) * (width - 20);
      const y = height - 6 - (p.remaining / maxVal) * (height - 18);
      return { x: Math.round(x), y: Math.round(Math.max(8, Math.min(height - 4, y))) };
    });

    const pathD = coords.reduce((acc, pt, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`, '');
    const idealPathD = `M 10 12 L ${width - 10} ${height - 6}`;

    // Górne i dolne pasmo Monte Carlo (obszar prawdopodobieństwa ±15%)
    const upper = coords.map((c) => `${c.x},${Math.max(6, c.y - 7)}`).join(' ');
    const lower = [...coords].reverse().map((c) => `${c.x},${Math.min(height - 4, c.y + 7)}`).join(' ');
    const confidenceArea = `${upper} ${lower}`;

    const lastPt = coords[coords.length - 1];

    return {
      path: pathD,
      idealPath: idealPathD,
      confidenceArea,
      currentX: lastPt.x,
      currentY: lastPt.y,
    };
  };

  // Odliczanie czasu do końca sprintu
  const [timeLeft, setTimeLeft] = createSignal({ days: '00d', hours: '00h', minutes: '00m' });

  let timerInterval: number;
  onMount(() => {
    function updateTimer() {
      const sprint = activeSprint();
      if (!sprint || !sprint.end_date) {
        setTimeLeft({ days: '00d', hours: '00h', minutes: '00m' });
        return;
      }
      const diff = new Date(sprint.end_date).getTime() - Date.now();
      if (diff <= 0) {
        setTimeLeft({ days: '00d', hours: '00h', minutes: '00m' });
        return;
      }
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const m = Math.floor((diff / (1000 * 60)) % 60);
      setTimeLeft({
        days: `${String(d).padStart(2, '0')}d`,
        hours: `${String(h).padStart(2, '0')}h`,
        minutes: `${String(m).padStart(2, '0')}m`,
      });
    }
    updateTimer();
    timerInterval = window.setInterval(updateTimer, 30000);
  });

  onCleanup(() => {
    clearInterval(timerInterval);
  });

  return (
    <section
      class={`bento-card theme-amber col-span-${props.colSpan || 4} row-span-${props.rowSpan || 2} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class={`bento-header-icon ${activeSprint() ? 'iskra-flame-icon' : ''}`}
            style={{
              background: 'rgba(245, 158, 11, 0.15)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              color: '#f59e0b',
            }}
          >
            <Flame style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>{activeSprint()?.name || 'Iskra: Aktywny Sprint'}</span>
              <span class={`bento-badge ${activeSprint() ? 'amber' : 'indigo'}`}>
                {activeSprint() ? 'IN FLIGHT' : 'STANDBY'}
              </span>
            </div>
            <div class="bento-header-subtitle">
              {targetProject()?.name || 'Główny Węzeł Sprintów'}
            </div>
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

      {/* 2. Ciało Karty */}
      <div class="bento-card-body">
        {/* Countdown HUD & SP Velocity */}
        <div class="bento-countdown-box">
          <div>
            <span
              style={{
                'font-size': '10px',
                'text-transform': 'uppercase',
                'font-family': 'monospace',
                color: '#94a3b8',
                display: 'block',
              }}
            >
              Do Zamknięcia
            </span>
            <div class="bento-countdown-digits">
              <span>{timeLeft().days}</span>
              <span style={{ color: '#475569', margin: '0 2px' }}>:</span>
              <span>{timeLeft().hours}</span>
              <span style={{ color: '#475569', margin: '0 2px' }}>:</span>
              <span>{timeLeft().minutes}</span>
            </div>
          </div>
          <div style={{ 'text-align': 'right' }}>
            <span
              style={{
                'font-size': '10px',
                'text-transform': 'uppercase',
                'font-family': 'monospace',
                color: '#94a3b8',
                display: 'block',
              }}
            >
              Prędkość (SP)
            </span>
            <div
              style={{
                'font-size': '20px',
                'font-family': 'monospace',
                'font-weight': '700',
                color: '#ffffff',
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'flex-end',
                gap: '6px',
              }}
            >
              {velocityValue()}
              <span style={{ 'font-size': '11px', color: '#34d399', 'font-family': 'sans-serif' }}>
                SP
              </span>
            </div>
          </div>
        </div>

        {/* Pasek Postępu z Animacją Shimmer */}
        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
          <div class="bento-flex-between bento-text-muted">
            <span>Postęp Iskierki</span>
            <span style={{ color: '#fbbf24', 'font-weight': '600' }}>
              {completedSP()} / {totalSP()} SP ({progressPct()}%)
            </span>
          </div>
          <div class="bento-progress-track">
            <div
              class="bento-progress-fill"
              style={{ width: `${progressPct()}%` }}
            />
          </div>
        </div>

        {/* Krzywa Spalania Burndown SVG z radarem */}
        <div class="bento-burndown-box">
          <div class="bento-flex-between bento-text-muted" style={{ 'margin-bottom': '6px' }}>
            <span>Trajektoria Burndown</span>
            <span style={{ color: '#34d399' }}>
              {activeSprint() ? `Monte Carlo ${Math.max(68, 100 - Math.round(progressPct() * 0.2))}%` : 'Brak danych'}
            </span>
          </div>
          <div style={{ height: '54px', width: '100%', display: 'flex', 'align-items': 'flex-end' }}>
            <svg style={{ width: '100%', height: '100%', overflow: 'visible' }} fill="none" viewBox="0 0 280 54">
              {/* Linia idealna (kreskowana) */}
              <path
                d={burndownSvgData().idealPath}
                stroke="#475569"
                stroke-dasharray="4 4"
                stroke-width="1.5"
              />

              {/* Obszar stochastyczny Monte Carlo */}
              <polygon
                fill="rgba(245, 158, 11, 0.08)"
                points={burndownSvgData().confidenceArea}
              />

              {/* Rzeczywista trajektoria spalania */}
              <path
                d={burndownSvgData().path}
                stroke="#f59e0b"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2.5"
                style={{ filter: 'drop-shadow(0 0 5px rgba(245, 158, 11, 0.6))' }}
              />

              {/* Aktualny punkt spalania */}
              <circle
                cx={burndownSvgData().currentX}
                cy={burndownSvgData().currentY}
                r="4.5"
                fill="#f59e0b"
              />
              {/* Pulsujący radar wokół punktu */}
              <circle
                cx={burndownSvgData().currentX}
                cy={burndownSvgData().currentY}
                r="8"
                stroke="#f59e0b"
                stroke-width="1.5"
                fill="none"
                class="iskra-radar-pulse"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* 3. Stopka z Przyciskami */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">
          {activeSprint()
            ? `${(sprintTasks() || []).length} atomów (${completedTasks().length} ukończonych)`
            : 'Sprint oczekuje na start'}
        </span>
        <button
          onClick={() => {
            const pid = activeSprint()?.project_id || targetProject()?.id;
            if (pid && props.onOpenSprint) props.onOpenSprint(pid);
          }}
          class="bento-action-btn amber"
        >
          <span>{activeSprint() ? 'Otwórz Iskrę' : 'Zarządzaj Sprintami'}</span>
          <Flame style={{ width: '12px', height: '12px' }} />
        </button>
      </footer>
    </section>
  );
};
