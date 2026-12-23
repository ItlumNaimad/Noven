import { type Component, Show } from 'solid-js';
import { Timer, Bot } from 'lucide-solid';
import { activeSprint } from '../../stores/sprintStore';
import { SprintTimer } from '../sprint/SprintTimer';
import type { AiActivityBanner } from '../../services/activeContextService';
import {
  pomodoroTimeLeft,
  formatTime,
  isPomodoroRunning,
  setIsInAppTimerOpen,
} from '../../stores/timerStore';

interface StatusBarProps {
  activeProjectName?: string;
  aiActivity?: AiActivityBanner | null;
  onNavigateToSprints?: () => void;
}

export const StatusBar: Component<StatusBarProps> = (props) => {
  return (
    <footer class="app-status-bar">
      <div class="status-left">
        <span class="status-indicator-dot"></span>
        <span class="status-text">SQLite: Połączono</span>
        {props.activeProjectName && (
          <span class="status-project">Projekt: <strong>{props.activeProjectName}</strong></span>
        )}
      </div>

      <div class="status-right" style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
        <Show when={props.aiActivity}>
          {(activity) => (
            <div
              class="status-ai-activity-pill"
              title={`Ostatnia aktywność agenta (${activity().sourceLabel}): ${activity().actionLabel}`}
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '5px',
                padding: '2px 8px',
                'border-radius': '9999px',
                'font-size': '11px',
                background: 'color-mix(in srgb, var(--accent, #6366f1) 16%, transparent)',
                border: '1px solid color-mix(in srgb, var(--accent, #6366f1) 40%, transparent)',
                color: 'var(--text-primary)',
                'white-space': 'nowrap',
              }}
            >
              <Bot size={12} color="var(--accent, #818cf8)" />
              <span>
                <strong>{activity().sourceLabel}:</strong> {activity().actionLabel}
              </span>
            </div>
          )}
        </Show>

        <div
          class="status-sprint-badge"
          style={{
            cursor: 'pointer',
            border: isPomodoroRunning() ? '1px solid var(--accent, #6366f1)' : undefined,
            display: 'inline-flex',
            'align-items': 'center',
            gap: '6px',
          }}
          onClick={() => setIsInAppTimerOpen((prev: boolean) => !prev)}
          title="Kliknij, aby pokazać/ukryć widget Pomodoro"
        >
          <Timer size={13} color="#f43f5e" />
          <span style={{ 'font-family': 'var(--font-mono)' }}>{formatTime(pomodoroTimeLeft())}</span>
        </div>

        <Show when={activeSprint()}>
          {(sprint) => (
            <div
              class="status-sprint-badge"
              onClick={() => props.onNavigateToSprints && props.onNavigateToSprints()}
              title="Kliknij, aby przejść do aktywnego sprintu"
            >
              <span class="sprint-name">{sprint().name}</span>
              <SprintTimer endDate={sprint().end_date} compact={true} />
            </div>
          )}
        </Show>
      </div>
    </footer>
  );
};
