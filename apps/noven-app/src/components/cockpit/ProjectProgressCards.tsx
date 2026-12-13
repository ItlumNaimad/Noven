import { type Component, For, createSignal, Show } from 'solid-js';
import { Calendar, ArrowUpRight, Filter, AlertTriangle, Check, X } from 'lucide-solid';
import type { CockpitProjectSummary } from '../../types/cockpit';
import { formatLocalDateISO } from '../../utils/dateLocal';

interface ProjectProgressCardsProps {
  projects: CockpitProjectSummary[];
  selectedProjectId: string | null;
  onFilterProject: (id: string | null) => void;
  onOpenProject: (id: string) => void;
  onSetTargetDate: (projectId: string, date: string | null) => void;
}

export const ProjectProgressCards: Component<ProjectProgressCardsProps> = (props) => {
  const [editingTargetDateProjectId, setEditingTargetDateProjectId] = createSignal<string | null>(null);
  const [inputDate, setInputDate] = createSignal('');

  const formatDeadline = (proj: CockpitProjectSummary) => {
    if (!proj.target_date) return null;
    const parts = proj.target_date.split('-');
    if (parts.length === 3) {
      return `${parts[2]}.${parts[1]}`;
    }
    return proj.target_date;
  };

  const getStatusLabel = (proj: CockpitProjectSummary) => {
    if (!proj.target_date || proj.days_remaining === null || proj.days_remaining === undefined) {
      return '+ Ustaw deadline';
    }
    const dateFormatted = formatDeadline(proj);
    if (proj.days_remaining < 0) {
      return `Deadline: ${dateFormatted} (${Math.abs(proj.days_remaining)} dni po)`;
    }
    if (proj.days_remaining === 0) {
      return `Deadline: DZIŚ (${dateFormatted})`;
    }
    return `Deadline: ${dateFormatted} (za ${proj.days_remaining} dni)`;
  };

  const handleStartEditDate = (e: MouseEvent, proj: CockpitProjectSummary) => {
    e.stopPropagation();
    setEditingTargetDateProjectId(proj.id);
    setInputDate(proj.target_date || formatLocalDateISO());
  };

  const handleSaveDate = (projectId: string) => {
    props.onSetTargetDate(projectId, inputDate() || null);
    setEditingTargetDateProjectId(null);
  };

  return (
    <div class="project-progress-grid">
      <For each={props.projects}>
        {(project) => {
          const isFiltered = () => props.selectedProjectId === project.id;

          return (
            <div 
              class="project-progress-card"
              style={{
                'border-color': isFiltered() ? project.color : undefined,
                'box-shadow': isFiltered() ? `0 0 16px ${project.color}33` : undefined,
              }}
            >
              <div class="project-card-header">
                <div class="project-card-title-group">
                  <div
                    class="project-card-color-dot"
                    style={{ background: project.color, color: project.color }}
                  />
                  <h4 
                    class="project-card-name" 
                    onClick={() => props.onOpenProject(project.id)}
                    title="Kliknij, aby przejść do projektu"
                  >
                    {project.name}
                  </h4>
                </div>

                {/* Deadline Badge */}
                <Show
                  when={editingTargetDateProjectId() !== project.id}
                  fallback={
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="date"
                        class="form-input"
                        style={{ padding: '4px 8px', 'font-size': '12px', width: '138px' }}
                        value={inputDate()}
                        onInput={(e) => setInputDate(e.currentTarget.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveDate(project.id);
                          if (e.key === 'Escape') setEditingTargetDateProjectId(null);
                        }}
                      />
                      <button
                        type="button"
                        class="btn btn-primary btn-sm btn-icon"
                        onClick={() => handleSaveDate(project.id)}
                        title="Zapisz deadline"
                        aria-label="Zapisz deadline"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm btn-icon"
                        onClick={() => setEditingTargetDateProjectId(null)}
                        title="Anuluj"
                        aria-label="Anuluj"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  }
                >
                  <span
                    class={`project-deadline-badge deadline-${project.status}`}
                    onClick={(e) => handleStartEditDate(e, project)}
                    title="Kliknij, aby zmienić termin oddania projektu"
                  >
                    <Show
                      when={project.status === 'warning' || project.status === 'overdue'}
                      fallback={<Calendar size={11} />}
                    >
                      <AlertTriangle size={11} />
                    </Show>
                    {getStatusLabel(project)}
                  </span>
                </Show>
              </div>

              {/* Progress bar and metrics */}
              <div class="project-progress-bar-container">
                <div class="project-progress-meta">
                  <span class="project-progress-percent" style={{ color: project.color }}>
                    {project.progress_percent}%
                  </span>
                  <span class="project-progress-tasks">
                    {project.completed_tasks} / {project.total_tasks} zadań
                  </span>
                </div>

                <div class="project-progress-track">
                  <div
                    class="project-progress-fill"
                    style={{
                      width: `${Math.min(100, Math.max(0, project.progress_percent))}%`,
                      background: `linear-gradient(90deg, ${project.color} 0%, #38bdf8 100%)`,
                    }}
                  />
                </div>
              </div>

              {/* Footer Actions */}
              <div class="project-card-footer">
                <button
                  type="button"
                  class="project-card-action-btn"
                  style={{
                    color: isFiltered() ? project.color : undefined,
                    'border-color': isFiltered() ? project.color : undefined,
                  }}
                  onClick={() => props.onFilterProject(isFiltered() ? null : project.id)}
                >
                  <Filter size={11} />
                  {isFiltered() ? 'Wszystkie zadania' : 'Filtruj zadania'}
                </button>

                <button
                  type="button"
                  class="project-card-action-btn"
                  onClick={() => props.onOpenProject(project.id)}
                >
                  Otwórz projekt
                  <ArrowUpRight size={12} />
                </button>
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
};
