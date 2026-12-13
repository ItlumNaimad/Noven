import { type Component, For, Show, createSignal } from 'solid-js';
import { Users, Plus, CheckCircle2, Clock, Activity } from 'lucide-solid';
import type { Task } from '../../types/kanban';
import { teamMembers, getInitials } from '../../stores/teamStore';
import { TeamModal } from '../team/TeamModal';

interface MemberWorkloadWidgetProps {
  tasks: Task[];
}

export const MemberWorkloadWidget: Component<MemberWorkloadWidgetProps> = (props) => {
  const [isTeamModalOpen, setIsTeamModalOpen] = createSignal(false);

  const getStats = (memberId: string) => {
    const assigned = props.tasks.filter((t) => t.assignee_id === memberId);
    const done = assigned.filter((t) => t.completed_at != null).length;
    const todo = assigned.length - done;
    const progressPercent = assigned.length > 0 ? Math.round((done / assigned.length) * 100) : 100;
    const isOverloaded = todo >= 6;
    return { total: assigned.length, todo, done, progressPercent, isOverloaded };
  };

  return (
    <div class="member-workload-widget">
      <div class="workload-widget-header">
        <div class="workload-widget-title">
          <Activity size={14} class="workload-header-icon" />
          <span>Obciążenie Załogi Projektu</span>
        </div>
        <button
          type="button"
          class="btn btn-secondary workload-manage-btn"
          onClick={() => setIsTeamModalOpen(true)}
        >
          <Users size={13} color="#6366f1" />
          <span>Zarządzaj Załogą</span>
        </button>
      </div>

      <TeamModal isOpen={isTeamModalOpen()} onClose={() => setIsTeamModalOpen(false)} />

      <Show
        when={teamMembers().length > 0}
        fallback={
          <div class="workload-empty-state">
            <Users size={22} class="empty-icon" />
            <span>Brak przypisanych członków załogi do tego projektu.</span>
            <button
              type="button"
              class="btn btn-primary workload-add-first-btn"
              onClick={() => setIsTeamModalOpen(true)}
            >
              <Plus size={12} />
              <span>Dodaj pierwszą osobę</span>
            </button>
          </div>
        }
      >
        <div class="members-grid">
          <For each={teamMembers()}>
            {(member) => {
              const stats = getStats(member.id);
              return (
                <div class="member-card">
                  <div class="member-card-top">
                    <div
                      class="team-avatar"
                      style={{
                        background: member.avatar_color,
                        width: '38px',
                        height: '38px',
                        'box-shadow': `0 0 10px ${member.avatar_color}55`,
                      }}
                    >
                      <Show
                        when={member.avatar_url}
                        fallback={<span>{getInitials(member.name)}</span>}
                      >
                        <img
                          src={member.avatar_url!}
                          alt={member.name}
                          onError={(e) => (e.currentTarget.style.display = 'none')}
                        />
                      </Show>
                    </div>
                    <div class="member-info">
                      <span class="member-name">{member.name}</span>
                      <span class="member-role">{member.role}</span>
                    </div>
                    <Show
                      when={stats.isOverloaded}
                      fallback={
                        <span class="member-capacity-badge optimal" title="Obciążenie zrównoważone">
                          Optymalne
                        </span>
                      }
                    >
                      <span class="member-capacity-badge overloaded" title="Wysokie obciążenie (> 5 aktywnych zadań)">
                        Przeciążenie
                      </span>
                    </Show>
                  </div>

                  {/* Pasek Wykonania Zadań */}
                  <div class="workload-progress-container">
                    <div class="workload-progress-bar">
                      <div
                        class="workload-progress-fill"
                        style={{
                          width: `${stats.progressPercent}%`,
                          background:
                            stats.total === 0
                              ? '#94a3b8'
                              : 'linear-gradient(90deg, #6366f1 0%, #10b981 100%)',
                        }}
                      />
                    </div>
                    <span class="workload-progress-pct">{stats.progressPercent}%</span>
                  </div>

                  <div class="member-stats">
                    <div class="m-stat" title="Łączna liczba przypisanych zadań">
                      <span class="m-stat-val">{stats.total}</span>
                      <span class="m-stat-lbl">Zadań</span>
                    </div>
                    <div class="m-stat" title="Zadania oczekujące na realizację">
                      <span class="m-stat-val todo">
                        <Clock size={10} />
                        {stats.todo}
                      </span>
                      <span class="m-stat-lbl">W toku</span>
                    </div>
                    <div class="m-stat" title="Zadania ukończone">
                      <span class="m-stat-val done">
                        <CheckCircle2 size={10} />
                        {stats.done}
                      </span>
                      <span class="m-stat-lbl">Gotowe</span>
                    </div>
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
};

