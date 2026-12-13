import { type Component, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Activity, Columns3, ChevronUp, ChevronDown, X, BarChart2 } from 'lucide-solid';
import type { Project } from '../../../types/kanban';
import type { ProjectKpiSummary, SprintVelocityStat } from '../../../types/chart';

interface TelemetryPrismWidgetProps {
  projects: Project[];
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onOpenCharts?: (projectId: string) => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const TelemetryPrismWidget: Component<TelemetryPrismWidgetProps> = (props) => {
  // Wybór aktywnego projektu
  const targetProject = () => props.projects?.[0];
  const targetProjectId = () => targetProject()?.id || '';

  // 1. Pobieranie podsumowania wskaźników KPI projektu z bazy SQLite
  const [kpi] = createResource(
    targetProjectId,
    async (pid) => {
      if (!pid) return null;
      try {
        return await invoke<ProjectKpiSummary>('get_project_kpi_summary', { projectId: pid });
      } catch (e) {
        console.error('Failed to load project KPI summary:', e);
        return null;
      }
    }
  );

  // 2. Pobieranie rzeczywistych danych prędkości (velocity) ostatnich sprintów
  const [velocities] = createResource(
    targetProjectId,
    async (pid) => {
      if (!pid) return [];
      try {
        return await invoke<SprintVelocityStat[]>('get_velocity_data', { projectId: pid, limit: 5 });
      } catch (e) {
        console.error('Failed to load velocity data in TelemetryPrismWidget:', e);
        return [];
      }
    }
  );

  // Obliczenia statystyczne wykresu słupkowego
  const maxVelocity = () => {
    const list = velocities() || [];
    if (list.length === 0) return 40;
    return Math.max(...list.map((v) => v.velocity), 10);
  };

  const avgVelocity = () => {
    const list = velocities() || [];
    if (list.length === 0) return 0;
    const sum = list.reduce((acc, v) => acc + v.velocity, 0);
    return Math.round((sum / list.length) * 10) / 10;
  };

  const getTechDebtColor = () => {
    const status = kpi()?.tech_debt_status;
    if (status === 'HIGH RISK') return '#f87171';
    if (status === 'MODERATE') return '#fbbf24';
    return '#34d399';
  };

  const getBadgeTheme = () => {
    const status = kpi()?.tech_debt_status;
    if (status === 'HIGH RISK') return 'amber';
    return 'emerald';
  };

  return (
    <section
      class={`bento-card theme-emerald col-span-${props.colSpan || 4} row-span-${props.rowSpan || 1} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#34d399',
            }}
          >
            <Activity style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Pryzmat Telemetria</span>
              <span class={`bento-badge ${getBadgeTheme()}`}>
                {kpi()?.tech_debt_status || 'STABILNY'}
              </span>
            </div>
            <div class="bento-header-subtitle">
              {targetProject()?.name || 'Velocity & Dług Techniczny'}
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

      {/* 2. Ciało Karty z Prawdziwymi Wskaźnikami SQLite */}
      <div class="bento-card-body">
        <div class="bento-metric-grid">
          {/* Cycle Time */}
          <div class="bento-metric-tile">
            <span class="label">Cycle Time</span>
            <span class="value">
              {kpi()?.cycle_time_days != null ? `${Number(kpi()?.cycle_time_days).toFixed(1)}d` : '—'}
            </span>
            <span class="sub" style={{ color: '#34d399' }}>
              {kpi()?.cycle_time_delta_days != null
                ? `${Number(kpi()?.cycle_time_delta_days) <= 0 ? '▼ ' : '▲ +'}${Math.abs(
                    Number(kpi()?.cycle_time_delta_days)
                  ).toFixed(1)}d`
                : 'Optymalny'}
            </span>
          </div>

          {/* Dług Techniczny */}
          <div class="bento-metric-tile">
            <span class="label">Dług Tech</span>
            <span class="value" style={{ color: getTechDebtColor() }}>
              {kpi()?.tech_debt_pct != null ? `${kpi()!.tech_debt_pct.toFixed(1)}%` : '0%'}
            </span>
            <span class="sub" style={{ color: getTechDebtColor() }}>
              {kpi()?.tech_debt_count != null
                ? `${kpi()!.tech_debt_count} zadań ryzyka`
                : 'W normie'}
            </span>
          </div>

          {/* Asystencja AI / Novus */}
          <div class="bento-metric-tile">
            <span class="label">AI Quotient</span>
            <span class="value" style={{ color: '#38bdf8' }}>
              {kpi()?.ai_assistance_pct != null ? `${kpi()!.ai_assistance_pct.toFixed(1)}%` : '0%'}
            </span>
            <span class="sub" style={{ color: '#818cf8' }}>
              {kpi()?.has_ai_run ? `${kpi()!.ai_tasks_count} zadań AI` : 'Novus AI Standby'}
            </span>
          </div>
        </div>

        {/* Rzeczywisty Wykres Słupkowy Velocity Cykli */}
        <div
          style={{
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid rgba(255, 255, 255, 0.04)',
            'border-radius': '10px',
            padding: '8px 12px',
          }}
        >
          <div class="bento-flex-between bento-text-muted" style={{ 'margin-bottom': '6px' }}>
            <span>Przepustowość Sprintów</span>
            <span style={{ color: '#34d399' }}>
              {avgVelocity() > 0 ? `Śr. ${avgVelocity()} SP` : 'Brak ukończonych'}
            </span>
          </div>

          <div style={{ display: 'flex', 'align-items': 'flex-end', gap: '8px', height: '28px' }}>
            <Show
              when={(velocities() || []).length > 0}
              fallback={
                /* Wskaźniki demonstracyjne/oczekujące, gdy w bazie brak jeszcze ukończonych sprintów */
                <>
                  <div
                    style={{
                      flex: '1',
                      height: '40%',
                      background: 'rgba(99, 102, 241, 0.25)',
                      'border-radius': '4px',
                    }}
                    title="Cykl 1: Oczekiwanie na sprint"
                  />
                  <div
                    style={{
                      flex: '1',
                      height: '55%',
                      background: 'rgba(99, 102, 241, 0.3)',
                      'border-radius': '4px',
                    }}
                    title="Cykl 2: Oczekiwanie na sprint"
                  />
                  <div
                    style={{
                      flex: '1',
                      height: '45%',
                      background: 'rgba(99, 102, 241, 0.3)',
                      'border-radius': '4px',
                    }}
                    title="Cykl 3: Oczekiwanie na sprint"
                  />
                  <div
                    style={{
                      flex: '1',
                      height: '65%',
                      background: 'rgba(16, 185, 129, 0.35)',
                      'border-radius': '4px',
                    }}
                    title="Cykl 4: Oczekiwanie na sprint"
                  />
                  <div
                    style={{
                      flex: '1',
                      height: '75%',
                      background: 'rgba(16, 185, 129, 0.65)',
                      'border-radius': '4px',
                      'box-shadow': '0 0 8px rgba(16, 185, 129, 0.3)',
                    }}
                    title="Bieżący Cykl w realizacji"
                  />
                </>
              }
            >
              <For each={velocities()}>
                {(v, idx) => {
                  const heightPct = Math.max(
                    18,
                    Math.min(100, Math.round((v.velocity / maxVelocity()) * 100))
                  );
                  const isLatest = () => idx() === (velocities()?.length || 1) - 1;
                  return (
                    <div
                      style={{
                        flex: '1',
                        height: `${heightPct}%`,
                        background: isLatest()
                          ? 'rgba(16, 185, 129, 0.85)'
                          : 'rgba(99, 102, 241, 0.5)',
                        'border-radius': '4px',
                        'box-shadow': isLatest() ? '0 0 10px rgba(16, 185, 129, 0.45)' : 'none',
                        transition: 'height 0.4s ease, background-color 0.2s',
                        cursor: 'pointer',
                      }}
                      title={`${v.sprint_name}: ${v.velocity} SP`}
                    />
                  );
                }}
              </For>
            </Show>
          </div>
        </div>
      </div>

      {/* 3. Stopka z Przyciskami */}
      <footer class="bento-card-footer">
        <span class="bento-text-muted">
          {kpi() ? `${kpi()!.completed_tasks_count} / ${kpi()!.total_tasks_count} ukończonych` : 'Analiza Monte Carlo'}
        </span>
        <button
          onClick={() => {
            const firstId = targetProjectId();
            if (firstId && props.onOpenCharts) {
              props.onOpenCharts(firstId);
            }
          }}
          class="bento-action-btn emerald"
        >
          <span>Pełna Macierz</span>
          <BarChart2 style={{ width: '12px', height: '12px' }} />
        </button>
      </footer>
    </section>
  );
};
