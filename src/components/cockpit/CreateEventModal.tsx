import { type Component, createSignal, For, Show } from 'solid-js';
import { X, Calendar, Clock, Tag, Briefcase, AlignLeft } from 'lucide-solid';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';

interface CreateEventModalProps {
  isOpen: boolean;
  projects: CockpitProjectSummary[];
  defaultDate?: string;
  onClose: () => void;
  onSave: (event: Partial<CalendarEvent>) => void;
}

export const CreateEventModal: Component<CreateEventModalProps> = (props) => {
  const [title, setTitle] = createSignal('');
  const [date, setDate] = createSignal(props.defaultDate || new Date().toISOString().split('T')[0]);
  const [time, setTime] = createSignal('');
  const [eventType, setEventType] = createSignal<CalendarEvent['event_type']>('meeting');
  const [projectId, setProjectId] = createSignal<string>('');
  const [description, setDescription] = createSignal('');
  const [color, setColor] = createSignal('#6366f1');

  const eventTypes: { type: CalendarEvent['event_type']; label: string; color: string }[] = [
    { type: 'meeting', label: 'Spotkanie / Call', color: '#38bdf8' },
    { type: 'deadline', label: 'Termin Oddania / Deadline', color: '#ef4444' },
    { type: 'lecture', label: 'Zajęcia / Laborki', color: '#a855f7' },
    { type: 'exam', label: 'Egzamin / Obrona', color: '#f59e0b' },
    { type: 'event', label: 'Inne Wydarzenie', color: '#6366f1' },
  ];

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    if (!title().trim()) return;

    props.onSave({
      title: title().trim(),
      event_date: time() ? `${date()}T${time()}` : date(),
      event_type: eventType(),
      project_id: projectId() || null,
      description: description().trim(),
      color: color(),
      all_day: !time(),
    });

    // Reset
    setTitle('');
    setDescription('');
    setTime('');
    props.onClose();
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" onClick={(e) => e.stopPropagation()} style={{ "max-width": "460px" }}>
          <div class="modal-header">
            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
              <Calendar size={18} color="#38bdf8" />
              <h3>Dodaj Wydarzenie / Spotkanie</h3>
            </div>
            <button class="modal-close-btn" onClick={props.onClose}>
              <X size={16} />
            </button>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', 'flex-direction': 'column', gap: '14px', "padding-top": "12px" }}>
            <div>
              <label class="form-label">Tytuł wydarzenia *</label>
              <input
                type="text"
                class="form-input"
                placeholder="np. Konsultacje z wirtualizacji, Obrona projektu..."
                value={title()}
                onInput={(e) => setTitle(e.currentTarget.value)}
                autofocus
                required
              />
            </div>

            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px' }}>
              <div>
                <label class="form-label">
                  <Calendar size={13} style={{ display: 'inline', 'margin-right': '4px' }} />
                  Data *
                </label>
                <input
                  type="date"
                  class="form-input"
                  value={date()}
                  onInput={(e) => setDate(e.currentTarget.value)}
                  required
                />
              </div>

              <div>
                <label class="form-label">
                  <Clock size={13} style={{ display: 'inline', 'margin-right': '4px' }} />
                  Godzina (opcjonalnie)
                </label>
                <input
                  type="time"
                  class="form-input"
                  value={time()}
                  onInput={(e) => setTime(e.currentTarget.value)}
                />
              </div>
            </div>

            <div>
              <label class="form-label">
                <Tag size={13} style={{ display: 'inline', 'margin-right': '4px' }} />
                Typ wydarzenia
              </label>
              <div style={{ display: 'flex', 'flex-wrap': 'wrap', gap: '6px' }}>
                <For each={eventTypes}>
                  {(item) => (
                    <button
                      type="button"
                      class="filter-chip"
                      classList={{ active: eventType() === item.type }}
                      style={{
                        'border-color': eventType() === item.type ? item.color : undefined,
                        color: eventType() === item.type ? item.color : undefined,
                      }}
                      onClick={() => {
                        setEventType(item.type);
                        setColor(item.color);
                      }}
                    >
                      {item.label}
                    </button>
                  )}
                </For>
              </div>
            </div>

            <div>
              <label class="form-label">
                <Briefcase size={13} style={{ display: 'inline', 'margin-right': '4px' }} />
                Powiązany projekt (opcjonalnie)
              </label>
              <select
                class="form-input"
                value={projectId()}
                onChange={(e) => setProjectId(e.currentTarget.value)}
              >
                <option value="">(Wydarzenie ogólne / osobiste)</option>
                <For each={props.projects}>
                  {(proj) => <option value={proj.id}>{proj.name}</option>}
                </For>
              </select>
            </div>

            <div>
              <label class="form-label">
                <AlignLeft size={13} style={{ display: 'inline', 'margin-right': '4px' }} />
                Notatki / Opis
              </label>
              <textarea
                class="form-input"
                rows={3}
                placeholder="Dodatkowe informacje, link do spotkania, sala..."
                value={description()}
                onInput={(e) => setDescription(e.currentTarget.value)}
              />
            </div>

            <div style={{ display: 'flex', 'justify-content': 'flex-end', gap: '10px', 'margin-top': '8px' }}>
              <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                Anuluj
              </button>
              <button type="submit" class="btn btn-primary" style={{ background: color() }}>
                Zapisz wydarzenie
              </button>
            </div>
          </form>
        </div>
      </div>
    </Show>
  );
};
