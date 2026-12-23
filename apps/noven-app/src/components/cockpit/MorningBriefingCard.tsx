import { type Component, createMemo, For, Show } from 'solid-js';
import {
  Sparkles,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Clock,
  Target,
  CalendarPlus,
} from 'lucide-solid';
import {
  buildMorningBriefing,
  type SuggestedFocusBlock,
} from '../../utils/morningBriefing';
import type { Task } from '../../types/kanban';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';

interface MorningBriefingCardProps {
  tasks: Task[];
  events: CalendarEvent[];
  projects: CockpitProjectSummary[];
  expanded: boolean;
  onToggleExpanded: () => void;
  onOpenTask: (task: Task) => void;
  onApplyFocusBlock: (block: SuggestedFocusBlock) => void;
}

export const MorningBriefingCard: Component<MorningBriefingCardProps> = (props) => {
  const briefing = createMemo(() =>
    buildMorningBriefing({
      tasks: props.tasks,
      events: props.events,
      projects: props.projects,
    })
  );

  return (
    <section class="morning-briefing-card" aria-label="Poranny Briefing AI">
      <div class="morning-briefing-header">
        <button
          type="button"
          class="cockpit-collapsible-btn"
          onClick={props.onToggleExpanded}
          aria-expanded={props.expanded}
        >
          <Show when={props.expanded} fallback={<ChevronDown size={16} />}>
            <ChevronUp size={16} />
          </Show>
          <Sparkles size={16} color="#818cf8" />
          <h3 class="cockpit-section-title" style={{ margin: 0 }}>
            Poranny Briefing AI
          </h3>
          <span class="morning-briefing-offline-pill" title="100% lokalny algorytm — bez kluczy zewnętrznych">
            Offline
          </span>
        </button>
        <span class="morning-briefing-summary">{briefing().summaryText}</span>
      </div>

      <Show when={props.expanded}>
        <div class="morning-briefing-grid">
          {/* Top 3 priorities */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <Target size={13} color="#6366f1" />
              <span>Top 3 priorytety</span>
            </div>
            <Show
              when={briefing().topPriorities.length > 0}
              fallback={<p class="morning-briefing-empty">Brak pilnych zadań do priorytetyzacji.</p>}
            >
              <For each={briefing().topPriorities}>
                {(item, idx) => (
                  <button
                    type="button"
                    class="morning-briefing-item"
                    onClick={() => props.onOpenTask(item.task)}
                  >
                    <span class="morning-briefing-rank">{idx() + 1}</span>
                    <div class="morning-briefing-item-body">
                      <span class="morning-briefing-item-title">{item.task.title}</span>
                      <span class="morning-briefing-item-meta">
                        <span
                          class="morning-briefing-proj-dot"
                          style={{ background: item.projectColor }}
                        />
                        {item.projectName} · {item.reason}
                      </span>
                    </div>
                  </button>
                )}
              </For>
            </Show>
          </div>

          {/* Overdue / Risks */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <AlertTriangle size={13} color="#f59e0b" />
              <span>Zaległości i ryzyka</span>
            </div>
            <Show
              when={briefing().overdueRisks.length > 0}
              fallback={<p class="morning-briefing-empty">Brak zaległych zadań — czysty start dnia.</p>}
            >
              <For each={briefing().overdueRisks}>
                {(item) => (
                  <button
                    type="button"
                    class="morning-briefing-item is-risk"
                    onClick={() => props.onOpenTask(item.task)}
                  >
                    <AlertTriangle size={12} color="#ef4444" />
                    <div class="morning-briefing-item-body">
                      <span class="morning-briefing-item-title">{item.task.title}</span>
                      <span class="morning-briefing-item-meta">
                        {item.projectName} · termin {item.task.due_date?.slice(0, 10)}
                      </span>
                    </div>
                  </button>
                )}
              </For>
            </Show>
          </div>

          {/* Suggested Focus Blocks */}
          <div class="morning-briefing-col">
            <div class="morning-briefing-col-title">
              <Clock size={13} color="#10b981" />
              <span>Proponowane bloki fokusu</span>
            </div>
            <Show
              when={briefing().suggestedFocusBlocks.length > 0}
              fallback={
                <p class="morning-briefing-empty">
                  Brak wolnych okien ≥30 min lub zadań do zaplanowania.
                </p>
              }
            >
              <For each={briefing().suggestedFocusBlocks}>
                {(block) => (
                  <div class="morning-briefing-focus-row">
                    <div class="morning-briefing-focus-info">
                      <span class="morning-briefing-focus-time">
                        {block.startTime}–{block.endTime}
                      </span>
                      <span class="morning-briefing-item-title">{block.task.title}</span>
                    </div>
                    <button
                      type="button"
                      class="morning-briefing-apply-btn"
                      onClick={() => props.onApplyFocusBlock(block)}
                      title="Utwórz blok fokusu w kalendarzu i zaplanuj zadanie na dziś"
                    >
                      <CalendarPlus size={12} />
                      <span>Zastosuj fokus</span>
                    </button>
                  </div>
                )}
              </For>
            </Show>
          </div>
        </div>
      </Show>
    </section>
  );
};
