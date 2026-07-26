import { type Component, For } from 'solid-js';
import type { Task } from '../../types/kanban';

interface MemberWorkloadWidgetProps {
  tasks: Task[];
}

// Mockowani członkowie zespołu
const MOCK_MEMBERS = [
  { id: 'm1', name: 'Jan Kowalski', role: 'Frontend Developer', avatar: 'JK' },
  { id: 'm2', name: 'Anna Nowak', role: 'UX Designer', avatar: 'AN' },
  { id: 'm3', name: 'Ty (Właściciel)', role: 'Tech Lead', avatar: 'TY' },
];

export const MemberWorkloadWidget: Component<MemberWorkloadWidgetProps> = (props) => {
  const getStats = (memberId: string) => {
    // Mock przypisania na podstawie tytulu zadania do konkretnego id czlonka
    let assigned = props.tasks.filter(t => (t.title.length % 3) === parseInt(memberId.replace('m', '')) % 3);
    
    // Fallback: jeśli nie mamy zadań dla m3 i zadania w ogóle istnieją
    if (memberId === 'm3' && assigned.length === 0 && props.tasks.length > 0) {
      assigned = props.tasks;
    }

    const done = assigned.filter(t => t.completed_at != null).length;
    const todo = assigned.length - done;
    
    return { total: assigned.length, todo, done };
  };

  return (
    <div class="member-workload-widget">
      <h4>Zespół Projektu</h4>
      <div class="members-grid">
        <For each={MOCK_MEMBERS}>
          {(member) => {
            const stats = getStats(member.id);
            return (
              <div class="member-card">
                <div class="member-avatar">{member.avatar}</div>
                <div class="member-info">
                  <span class="member-name">{member.name}</span>
                  <span class="member-role">{member.role}</span>
                </div>
                <div class="member-stats">
                  <div class="m-stat">
                    <span class="m-stat-val">{stats.total}</span>
                    <span class="m-stat-lbl">Zadań</span>
                  </div>
                  <div class="m-stat">
                    <span class="m-stat-val todo">{stats.todo}</span>
                    <span class="m-stat-lbl">TODO</span>
                  </div>
                  <div class="m-stat">
                    <span class="m-stat-val done">{stats.done}</span>
                    <span class="m-stat-lbl">Done</span>
                  </div>
                </div>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
};
