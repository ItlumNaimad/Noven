import { type Component, createSignal, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Triangle, Sparkles, CheckCircle2 } from 'lucide-solid';
import type { TaskGroupInfo, ProjectKpiSummary } from '../../types/chart';
import type { Task } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';
import { isDateOverdue } from '../../utils/dateLocal';
import { BarChart } from './BarChart';
import { ProgressCircle } from './ProgressCircle';
import { VelocityChart } from './VelocityChart';
import { SprintBurndown } from './SprintBurndown';
import '../../styles/charts.css';

export const ChartDashboard: Component<{ projectId: string }> = (props) => {
  const [range, setRange] = createSignal<number>(14);
  const [groupSlug, setGroupSlug] = createSignal<string>('all');
  const [drillDown, setDrillDown] = createSignal<{
    title: string;
    desc: string;
    filter: (t: Task) => boolean;
  } | null>(null);

  const [groups] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        const list = await invoke<TaskGroupInfo[]>('list_task_groups', { projectId: id });
        return list;
      } catch (e) {
        console.error('Failed to list task groups:', e);
        return [];
      }
    }
  );

  const [kpiSummary] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        const summary = await invoke<ProjectKpiSummary>('get_project_kpi_summary', { projectId: id });
        return summary;
      } catch (e) {
        console.error('Failed to load project KPI summary:', e);
        return null;
      }
    }
  );

  const [tasks] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        return await invoke<Task[]>('list_tasks', { projectId: id });
      } catch (e) {
        console.error('Failed to load tasks for drilldown:', e);
        return [];
      }
    }
  );

  return (
    <div class="charts-view-wrapper" style={{ "overflow-y": "auto" }}>
      {/* 1. Header Bar: Stitch Pryzmat Title & Live Telemetry */}
      <div class="pryzmat-header-card">
        <div class="pryzmat-title-cluster">
          <div class="pryzmat-main-title" style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
            <Triangle size={18} color="#8083ff" />
            <span>Pryzmat</span>
            <span style={{ opacity: 0.35 }}>—</span>
            <span class="sub">Project Health & Velocity Matrix</span>
            <span style={{ 
              display: "inline-flex", 
              "align-items": "center", 
              gap: "6px",
              padding: "2px 8px", 
              "border-radius": "12px", 
              background: "rgba(99, 102, 241, 0.15)",
              color: "#c0c1ff",
              "font-size": "11px",
              "font-family": "var(--font-mono)",
              "font-weight": 600,
              border: "1px solid rgba(144, 143, 160, 0.25)"
            }}>
              <span style={{ width: "6px", height: "6px", "border-radius": "50%", background: "#34d399", "box-shadow": "0 0 8px #34d399" }} />
              Live Telemetry
            </span>
          </div>
          <div class="pryzmat-subtitle">
            Wydajność operacyjna, tempo dowozu atomów i wskaźniki długu technicznego w czasie rzeczywistym
          </div>
        </div>

        {/* Filtry sterujące (Zakres dni & Grupa) */}
        <div style={{ display: 'flex', 'align-items': 'center', gap: '12px', 'flex-wrap': 'wrap' }}>
          <div class="control-group" style={{ margin: 0 }}>
            <label style={{ "font-size": "11px", "font-family": "var(--font-mono)", color: "#908fa0", "text-transform": "uppercase" }}>
              Zakres:
            </label>
            <div style={{ display: 'flex', gap: '4px' }}>
              {[7, 14, 30].map((d) => (
                <button
                  type="button"
                  onClick={() => setRange(d)}
                  style={{
                    padding: '3px 8px',
                    'border-radius': '6px',
                    'font-size': '11px',
                    'font-family': 'var(--font-mono)',
                    'font-weight': range() === d ? 700 : 500,
                    background: range() === d ? 'rgba(99, 102, 241, 0.3)' : 'rgba(255, 255, 255, 0.04)',
                    color: range() === d ? '#ffffff' : '#908fa0',
                    border: range() === d ? '1px solid #8083ff' : '1px solid rgba(144, 143, 160, 0.2)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <div class="control-group" style={{ margin: 0 }}>
            <label style={{ "font-size": "11px", "font-family": "var(--font-mono)", color: "#908fa0", "text-transform": "uppercase" }}>
              Grupa:
            </label>
            <select
              class="chart-select"
              value={groupSlug()}
              onChange={(e) => setGroupSlug(e.currentTarget.value)}
              style={{ padding: "3px 8px", "font-size": "11px" }}
            >
              <option value="all">Wszystkie grupy</option>
              <For each={groups() || []}>
                {(g) => <option value={g.slug}>{g.name}</option>}
              </For>
            </select>
          </div>
        </div>
      </div>

      {/* 2. 4 Kluczowe Karty KPI (Stitch Pryzmat) - Interaktywne z Drill-Down */}
      <div class="pryzmat-kpi-grid">
        {/* KPI 1: Cycle Time */}
        <div 
          class="pryzmat-kpi-card"
          style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
          onClick={() => setDrillDown({
            title: 'Ukończone Atomy (Cycle Time)',
            desc: 'Lista zadań zrealizowanych w tym projekcie, na bazie których mierzona jest dynamika dostarczania.',
            filter: (t) => !!t.completed_at,
          })}
          title="Kliknij, aby wyświetlić listę ukończonych zadań"
        >
          <div>
            <div class="kpi-header">
              <span class="kpi-label">Cycle Time</span>
              <span class={`kpi-badge ${kpiSummary()?.cycle_time_delta_days !== null && (kpiSummary()?.cycle_time_delta_days ?? 0) <= 0 ? 'stable' : ''}`}>
                {kpiSummary()?.cycle_time_delta_days !== null && kpiSummary()?.cycle_time_delta_days !== undefined ? (
                  <>
                    <span>{(kpiSummary()!.cycle_time_delta_days! <= 0 ? '↓' : '↑')}</span>{' '}
                    {Math.abs(kpiSummary()!.cycle_time_delta_days!).toFixed(1)}d
                  </>
                ) : (
                  <span>Bazowy</span>
                )}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">
                {kpiSummary()?.cycle_time_days !== null && kpiSummary()?.cycle_time_days !== undefined
                  ? `${kpiSummary()!.cycle_time_days!.toFixed(1)}d`
                  : '0.0d'}
              </span>
              <span class="kpi-target">Średnia (Avg) 🔍</span>
            </div>
            <div class="kpi-subtext" style={{ color: (kpiSummary()?.completed_tasks_count ?? 0) > 0 ? "#34d399" : "#908fa0" }}>
              <span>{kpiSummary()?.completed_tasks_count ? '✓' : '•'}</span>
              <span>
                {kpiSummary()?.completed_tasks_count
                  ? `${kpiSummary()!.completed_tasks_count} ukończonych atomów (zobacz)`
                  : 'Brak ukończonych zadań w projekcie'}
              </span>
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', 'justify-content': 'space-between', 'font-size': '10px', 'font-family': 'var(--font-mono)', color: '#908fa0', 'margin-top': '8px' }}>
              <span>Ukończone atomy: {kpiSummary()?.completed_tasks_count ?? 0}</span>
              <span>Razem w projekcie: {kpiSummary()?.total_tasks_count ?? 0}</span>
            </div>
            <div class="kpi-progress-track">
              <div
                class="kpi-progress-fill"
                style={{
                  width: `${
                    kpiSummary()?.total_tasks_count
                      ? Math.round(((kpiSummary()?.completed_tasks_count ?? 0) / kpiSummary()!.total_tasks_count) * 100)
                      : 0
                  }%`,
                  background: '#34d399',
                }}
              />
            </div>
          </div>
        </div>

        {/* KPI 2: Sprint Predictability / Dowóz Atomów */}
        <div 
          class="pryzmat-kpi-card"
          style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
          onClick={() => setDrillDown({
            title: 'Wszystkie Atomy Projektu (Predictability)',
            desc: 'Kompletne zestawienie zadań projektu pod kątem realizacji celów i zaangażowania zespołu.',
            filter: () => true,
          })}
          title="Kliknij, aby wyświetlić listę zadań projektu"
        >
          <div>
            <div class="kpi-header">
              <span class="kpi-label">Sprint Predictability</span>
              <span class={`kpi-badge ${(kpiSummary()?.delivery_rate_pct ?? 0) >= 70 ? 'stable' : ''}`}>
                {kpiSummary()?.active_sprint_name ? `ISKRA: ${kpiSummary()!.active_sprint_name}` : 'PROJEKT'}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">{kpiSummary()?.delivery_rate_pct?.toFixed(1) ?? '0.0'}%</span>
              <span class="kpi-target">{kpiSummary()?.active_sprint_name ? 'Aktywna Iskra 🔍' : 'Ukończone / Wszystkie 🔍'}</span>
            </div>
            <div class="kpi-subtext">
              <span style={{ color: "#8083ff" }}>•</span>
              <span>
                {kpiSummary()?.active_sprint_name
                  ? `${kpiSummary()!.sprint_completed_sp} z ${kpiSummary()!.sprint_total_sp} SP zrealizowanych`
                  : `${kpiSummary()?.completed_tasks_count ?? 0} z ${kpiSummary()?.total_tasks_count ?? 0} atomów zamkniętych`}
              </span>
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', 'justify-content': 'space-between', 'font-size': '10px', 'font-family': 'var(--font-mono)', color: '#908fa0', 'margin-top': '8px' }}>
              <span>Osiągnięto: {kpiSummary()?.active_sprint_name ? `${kpiSummary()!.sprint_completed_sp} SP` : `${kpiSummary()?.completed_tasks_count ?? 0} atomów`}</span>
              <span>Łącznie: {kpiSummary()?.active_sprint_name ? `${kpiSummary()!.sprint_total_sp} SP` : `${kpiSummary()?.total_tasks_count ?? 0} atomów`}</span>
            </div>
            <div class="kpi-progress-track">
              <div class="kpi-progress-fill" style={{ width: `${Math.min(100, Math.max(0, kpiSummary()?.delivery_rate_pct ?? 0))}%` }} />
            </div>
          </div>
        </div>

        {/* KPI 3: Technical Debt Ratio */}
        <div 
          class="pryzmat-kpi-card"
          style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
          onClick={() => setDrillDown({
            title: 'Zadania Zagrożone (Dług Techniczny)',
            desc: 'Otwarte atomy przeterminowane, o wysokim/krytycznym priorytecie, bez estymacji lub oznaczone jako bug/fix/refactor/dług.',
            filter: (t) => {
              if (t.completed_at) return false;
              const isOverdue = isDateOverdue(t.due_date, false);
              const highOrCritical = t.priority === 'critical' || t.priority === 'high';
              const noEstimate = t.estimated_hours === null || t.estimated_hours === undefined;
              const titleLower = t.title.toLowerCase();
              const descLower = (t.description || '').toLowerCase();
              const debtKeyword =
                titleLower.includes('refactor') ||
                titleLower.includes('debt') ||
                titleLower.includes('dług') ||
                titleLower.includes('bug') ||
                titleLower.includes('fix') ||
                descLower.includes('refactor') ||
                descLower.includes('debt');
              return isOverdue || highOrCritical || noEstimate || debtKeyword;
            },
          })}
          title="Kliknij, aby wyświetlić zadania zaliczane do długu technicznego"
        >
          <div>
            <div class="kpi-header">
              <span class="kpi-label">Technical Debt</span>
              <span class={`kpi-badge ${(kpiSummary()?.tech_debt_pct ?? 0) <= 15 ? 'stable' : ''}`}>
                {kpiSummary()?.tech_debt_status ?? 'LOW RISK'}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">{kpiSummary()?.tech_debt_pct?.toFixed(1) ?? '0.0'}%</span>
              <span class="kpi-target">{kpiSummary()?.tech_debt_count ?? 0} atomów długu 🔍</span>
            </div>
            <div class="kpi-subtext" style={{ color: (kpiSummary()?.tech_debt_count ?? 0) > 0 ? "#f59e0b" : "#34d399" }}>
              <span>•</span>
              <span>
                {(kpiSummary()?.tech_debt_count ?? 0) > 0
                  ? `${kpiSummary()!.tech_debt_count} zadań przeterminowanych / bez estymacji`
                  : 'Brak zidentyfikowanego długu'}
              </span>
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'font-size': '10px', 'font-family': 'var(--font-mono)', color: '#a78bfa', 'margin-top': '8px' }}>
              <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                <Sparkles size={10} color="#a78bfa" />
                <span>AI Novus</span>
              </span>
              <span style={{ color: kpiSummary()?.has_ai_run ? '#34d399' : '#908fa0' }}>
                {kpiSummary()?.has_ai_run ? 'Zweryfikowano' : 'Zaktualizuje się po uruchomieniu AI Novusa'}
              </span>
            </div>
            <div class="kpi-segmented-track">
              <div 
                style={{ 
                  width: `${Math.min(100, Math.max(4, kpiSummary()?.tech_debt_pct ?? 0))}%`, 
                  background: (kpiSummary()?.tech_debt_pct ?? 0) > 20 ? "#ef4444" : "#f59e0b" 
                }} 
                title={`Dług techniczny: ${kpiSummary()?.tech_debt_pct ?? 0}%`} 
              />
              <div 
                style={{ 
                  width: `${100 - Math.min(100, Math.max(4, kpiSummary()?.tech_debt_pct ?? 0))}%`, 
                  background: "rgba(99, 102, 241, 0.45)" 
                }} 
                title="Zdrowe atomy" 
              />
            </div>
          </div>
        </div>

        {/* KPI 4: AI Assistance Quotient */}
        <div 
          class="pryzmat-kpi-card"
          style={{ cursor: 'pointer', transition: 'all 0.15s ease' }}
          onClick={() => setDrillDown({
            title: 'Atomy Wygenerowane / Wspomagane przez AI Novus',
            desc: 'Zadania powstałe lub dekomponowane przy udziale sztucznej inteligencji.',
            filter: (t) => t.source !== 'ui' || !!t.nvt_source_id,
          })}
          title="Kliknij, aby wyświetlić zadania wygenerowane z udziałem AI"
        >
          <div>
            <div class="kpi-header">
              <span class="kpi-label">AI Assistance</span>
              <span class={`kpi-badge ${kpiSummary()?.has_ai_run ? 'copilot' : ''}`}>
                {kpiSummary()?.has_ai_run ? 'NOVUS CO-PILOT' : 'OCZEKUJE NA NOVUSA'}
              </span>
            </div>
            <div class="kpi-value-row">
              <span class="kpi-value">{kpiSummary()?.ai_assistance_pct?.toFixed(1) ?? '0.0'}%</span>
              <span class="kpi-target">{kpiSummary()?.has_ai_run ? 'Współczynnik syntezy 🔍' : 'Brak sesji AI 🔍'}</span>
            </div>
            <div class="kpi-subtext" style={{ color: "#d8b4fe", display: 'flex', 'align-items': 'center', gap: '4px' }}>
              <Sparkles size={12} color="#d8b4fe" />
              <span>
                {kpiSummary()?.has_ai_run
                  ? `${kpiSummary()!.ai_tasks_count} z ${kpiSummary()!.total_tasks_count} atomów AI`
                  : 'Zaktualizuje się po uruchomieniu AI Novusa'}
              </span>
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', 'justify-content': 'space-between', 'font-size': '10px', 'font-family': 'var(--font-mono)', color: '#908fa0', 'margin-top': '8px' }}>
              <span>Dekompozycja Novus</span>
              <span style={{ color: kpiSummary()?.has_ai_run ? "#34d399" : "#c0c1ff" }}>
                {kpiSummary()?.has_ai_run ? `${kpiSummary()!.ai_tasks_count} atomów aktywnych` : 'Tryb manualny'}
              </span>
            </div>
            <div class="kpi-progress-track">
              <div 
                class="kpi-progress-fill purple" 
                style={{ width: `${Math.min(100, Math.max(0, kpiSummary()?.ai_assistance_pct ?? 0))}%` }} 
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Bento Grid: Wykresy Analityczne */}
      <div class="charts-dashboard">
        <div class="chart-card">
          <div class="chart-header">
            <h3 class="chart-title">
              Prędkość Zespołu (Velocity w minionych Iskrach)
            </h3>
          </div>
          <div class="chart-container">
            <VelocityChart projectId={props.projectId} />
          </div>
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h3 class="chart-title">Burndown Chart (Bieżąca Iskra)</h3>
          </div>
          <div class="chart-container">
            <SprintBurndown projectId={props.projectId} />
          </div>
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h3 class="chart-title">Rozkład Zadań w Kolumnach Kanbana</h3>
          </div>
          <div class="chart-container">
            <ProgressCircle projectId={props.projectId} />
          </div>
        </div>

        <div class="chart-card">
          <div class="chart-header">
            <h3 class="chart-title">
              Ukończone Atomy (Ost. {range()} dni
              {groupSlug() !== 'all' ? ` — Grupa: ${groupSlug()}` : ''})
            </h3>
          </div>
          <div class="chart-container">
            <BarChart projectId={props.projectId} days={range()} groupSlug={groupSlug()} />
          </div>
        </div>
      </div>

      {/* 4. Modal / Drawer Drill-Down KPI */}
      <Show when={drillDown()}>
        {(dd) => {
          const filteredTasks = () => (tasks() || []).filter(dd().filter);
          return (
            <div 
              class="modal-overlay" 
              style={{ 
                position: 'fixed', 
                inset: 0, 
                background: 'rgba(0, 0, 0, 0.75)', 
                'z-index': 1000, 
                display: 'flex', 
                'align-items': 'center', 
                'justify-content': 'center', 
                padding: '16px' 
              }}
              onClick={() => setDrillDown(null)}
            >
              <div 
                class="modal-content"
                style={{ 
                  width: 'min(680px, 94vw)',
                  'max-width': '94vw',
                  'max-height': '84vh', 
                  display: 'flex', 
                  'flex-direction': 'column', 
                  background: 'var(--surface-elevated, #14141e)', 
                  border: '1px solid rgba(255, 255, 255, 0.15)', 
                  'border-radius': '12px', 
                  'box-shadow': '0 20px 40px rgba(0,0,0,0.6)' 
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', padding: '16px 20px', 'border-bottom': '1px solid rgba(255, 255, 255, 0.08)' }}>
                  <div>
                    <h3 style={{ margin: 0, 'font-size': '16px', color: '#ffffff', display: 'flex', 'align-items': 'center', gap: '8px' }}>
                      <Triangle size={16} color="#8083ff" />
                      <span>{dd().title}</span>
                      <span style={{ 'font-size': '12px', padding: '2px 8px', 'border-radius': '10px', background: 'rgba(99, 102, 241, 0.2)', color: '#c0c1ff' }}>
                        {filteredTasks().length} atomów
                      </span>
                    </h3>
                    <p style={{ margin: '4px 0 0 0', 'font-size': '12px', color: 'var(--text-muted, #94a3b8)' }}>
                      {dd().desc}
                    </p>
                  </div>
                  <button 
                    class="modal-close" 
                    onClick={() => setDrillDown(null)}
                    style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', 'font-size': '20px' }}
                  >
                    &times;
                  </button>
                </div>

                <div style={{ padding: '16px 20px', 'overflow-y': 'auto', flex: 1, display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
                  <Show 
                    when={filteredTasks().length > 0}
                    fallback={
                      <div style={{ 'text-align': 'center', padding: '30px 0', color: 'var(--text-muted)' }}>
                        Brak atomów spełniających kryteria tego wskaźnika.
                      </div>
                    }
                  >
                    <For each={filteredTasks()}>
                      {(task) => (
                        <div 
                          style={{
                            padding: '10px 14px',
                            background: 'rgba(255, 255, 255, 0.03)',
                            border: '1px solid rgba(255, 255, 255, 0.06)',
                            'border-radius': '8px',
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'space-between',
                            gap: '12px',
                          }}
                        >
                          <div style={{ display: 'flex', 'align-items': 'center', gap: '10px', flex: 1, 'min-width': 0 }}>
                            <span 
                              class="task-short-id" 
                              style={{ cursor: 'pointer' }}
                              title="Kliknij, aby skopiować @task"
                              onClick={() => {
                                const idToCopy = task.short_id || task.id.slice(0, 4);
                                navigator.clipboard.writeText(`@task{${idToCopy}}`);
                                toastStore.success(`Skopiowano @task{${idToCopy}}`);
                              }}
                            >
                              #{task.short_id || task.id.slice(0, 4)}
                            </span>
                            <span style={{ 'font-size': '13px', color: '#f1f5f9', 'font-weight': 500, overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' }}>
                              {task.title}
                            </span>
                          </div>

                          <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-shrink': 0 }}>
                            <span class={`priority-badge priority-${task.priority}`} style={{ 'font-size': '10px', padding: '2px 6px' }}>
                              {task.priority}
                            </span>
                            <Show when={task.due_date}>
                              <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                                📅 {task.due_date}
                              </span>
                            </Show>
                            <Show when={task.completed_at}>
                              <span style={{ 'font-size': '11px', color: '#10b981', display: 'flex', 'align-items': 'center', gap: '3px' }}>
                                <CheckCircle2 size={12} color="#10b981" />
                                <span>Ukończone</span>
                              </span>
                            </Show>
                          </div>
                        </div>
                      )}
                    </For>
                  </Show>
                </div>

                <div style={{ padding: '12px 20px', 'border-top': '1px solid rgba(255, 255, 255, 0.08)', display: 'flex', 'justify-content': 'flex-end' }}>
                  <button 
                    class="btn btn-secondary"
                    onClick={() => setDrillDown(null)}
                    style={{ padding: '6px 16px', 'font-size': '12px' }}
                  >
                    Zamknij
                  </button>
                </div>
              </div>
            </div>
          );
        }}
      </Show>
    </div>
  );
};
