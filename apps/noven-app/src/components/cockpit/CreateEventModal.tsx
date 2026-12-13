import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import { Calendar, Clock, Tag, Briefcase, AlignLeft, MapPin, Trash2 } from 'lucide-solid';
import type { CalendarEvent, CockpitProjectSummary } from '../../types/cockpit';
import { Modal } from '../common/Modal';
import { confirmAction } from '../../stores/confirmStore';
import { getContrastTextColor } from '../../utils/colorContrast';
import { formatLocalDate, splitDateTime } from '../../utils/calendarLayout';

interface CreateEventModalProps {
  isOpen: boolean;
  projects: CockpitProjectSummary[];
  defaultDate?: string;
  defaultTime?: string;
  defaultProjectId?: string | null;
  editingEvent?: CalendarEvent | null;
  onClose: () => void;
  onSave: (event: Partial<CalendarEvent>) => void;
  onDelete?: (eventId: string) => void;
}

function addHoursToHHMM(hhmm: string, deltaHours: number): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return '10:00';
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + deltaHours * 60));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export const CreateEventModal: Component<CreateEventModalProps> = (props) => {
  const [title, setTitle] = createSignal('');
  const [startDate, setStartDate] = createSignal(formatLocalDate(new Date()));
  const [endDate, setEndDate] = createSignal('');
  const [allDay, setAllDay] = createSignal(true);
  const [startTime, setStartTime] = createSignal('09:00');
  const [endTime, setEndTime] = createSignal('10:00');
  const [eventType, setEventType] = createSignal<CalendarEvent['event_type']>('meeting');
  const [projectId, setProjectId] = createSignal<string>('');
  const [location, setLocation] = createSignal('');
  const [description, setDescription] = createSignal('');
  const [color, setColor] = createSignal('#38bdf8');

  createEffect(() => {
    if (!props.isOpen) return;
    const ev = props.editingEvent;
    if (ev) {
      const startParsed = splitDateTime(ev.event_date);
      const endParsed = splitDateTime(ev.end_date);
      setTitle(ev.title || '');
      setStartDate(startParsed.date || formatLocalDate(new Date()));
      setEndDate(endParsed.date && endParsed.date !== startParsed.date ? endParsed.date : '');
      const isAllDay = ev.all_day || !startParsed.time;
      setAllDay(isAllDay);
      setStartTime(startParsed.time || '09:00');
      setEndTime(
        endParsed.time || (startParsed.time ? addHoursToHHMM(startParsed.time, 1) : '10:00')
      );
      setEventType(ev.event_type || 'event');
      setProjectId(ev.project_id || '');
      setLocation(ev.location || '');
      setDescription(ev.description || '');
      setColor(ev.color || '#38bdf8');
    } else {
      const baseDate = props.defaultDate || formatLocalDate(new Date());
      setTitle('');
      setStartDate(baseDate);
      setEndDate('');
      if (props.defaultTime) {
        setAllDay(false);
        setStartTime(props.defaultTime);
        setEndTime(addHoursToHHMM(props.defaultTime, 1));
      } else {
        setAllDay(true);
        setStartTime('09:00');
        setEndTime('10:00');
      }
      setEventType('meeting');
      setProjectId(props.defaultProjectId || '');
      setLocation('');
      setDescription('');
      setColor('#38bdf8');
    }
  });

  const eventTypes: { type: CalendarEvent['event_type']; label: string; color: string }[] = [
    { type: 'meeting', label: 'Spotkanie / Call', color: '#38bdf8' },
    { type: 'lecture', label: 'Zajęcia / Laborki', color: '#a855f7' },
    { type: 'deadline', label: 'Termin Oddania / Deadline', color: '#ef4444' },
    { type: 'exam', label: 'Egzamin / Obrona', color: '#f59e0b' },
    { type: 'call', label: 'Sync / Konsultacje', color: '#10b981' },
    { type: 'event', label: 'Inne Wydarzenie', color: '#6366f1' },
  ];

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    if (!title().trim()) return;

    const sDate = startDate();
    const rawEDate = endDate().trim();
    const eDate = rawEDate && rawEDate >= sDate ? rawEDate : '';

    let finalEventDate = sDate;
    let finalEndDate: string | null = eDate || null;

    if (!allDay()) {
      const sTime = startTime() || '09:00';
      const eTime = endTime() || addHoursToHHMM(sTime, 1);
      finalEventDate = `${sDate}T${sTime}`;
      const effectiveEndDay = eDate || sDate;
      // Na ten sam dzień upewniamy się, że godzina końca >= godziny startu
      const safeEndTime = effectiveEndDay === sDate && eTime <= sTime ? addHoursToHHMM(sTime, 1) : eTime;
      finalEndDate = `${effectiveEndDay}T${safeEndTime}`;
    }

    const base = props.editingEvent;
    props.onSave({
      ...(base ? { id: base.id, short_id: base.short_id, created_at: base.created_at } : {}),
      title: title().trim(),
      event_date: finalEventDate,
      end_date: finalEndDate,
      event_type: eventType(),
      project_id: projectId() || null,
      location: location().trim(),
      description: description().trim(),
      color: color(),
      all_day: allDay(),
    });

    props.onClose();
  };

  const handleDelete = async () => {
    const ev = props.editingEvent;
    if (!ev || !props.onDelete) return;
    const confirmed = await confirmAction({
      title: 'Usuń wydarzenie',
      message: `Czy na pewno chcesz usunąć wydarzenie „${ev.title}”?`,
      confirmLabel: 'Usuń',
      variant: 'danger',
    });
    if (confirmed) {
      props.onDelete(ev.id);
      props.onClose();
    }
  };

  return (
    <Modal
      isOpen={props.isOpen}
      onClose={props.onClose}
      title={props.editingEvent ? 'Edytuj Wydarzenie' : 'Dodaj Wydarzenie / Spotkanie'}
      headerIcon={<Calendar size={18} color={color()} />}
      width="520px"
    >
      <form id="create-event-form" onSubmit={handleSubmit} style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
        <div class="form-group">
          <label class="form-label">Tytuł wydarzenia *</label>
          <input
            type="text"
            class="form-input"
            placeholder="np. Wykład z Algorytmów, Konsultacje, Hackathon..."
            value={title()}
            onInput={(e) => setTitle(e.currentTarget.value)}
            autofocus
            required
          />
        </div>

        {/* Daty (start + koniec dla wydarzeń wielodniowych) */}
        <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px' }}>
          <div class="form-group">
            <label class="form-label">
              <Calendar size={12} />
              Data rozpoczęcia *
            </label>
            <input
              type="date"
              class="form-input"
              value={startDate()}
              onInput={(e) => setStartDate(e.currentTarget.value)}
              required
            />
          </div>

          <div class="form-group">
            <label class="form-label">
              <Calendar size={12} />
              Data zakończenia (opcjonalna)
            </label>
            <input
              type="date"
              class="form-input"
              min={startDate()}
              value={endDate()}
              onInput={(e) => setEndDate(e.currentTarget.value)}
              title="Ustaw późniejszą datę dla wydarzenia trwającego kilka dni"
            />
          </div>
        </div>

        {/* Przełącznik Cały dzień / Przedział godzinowy */}
        <div
          style={{
            display: 'flex',
            'flex-direction': 'column',
            gap: '10px',
            padding: '10px 12px',
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border-subtle)',
            'border-radius': '10px',
          }}
        >
          <label
            style={{
              display: 'flex',
              'align-items': 'center',
              gap: '8px',
              cursor: 'pointer',
              'font-size': '13px',
              'font-weight': 600,
              color: 'var(--text-primary)',
            }}
          >
            <input
              type="checkbox"
              checked={allDay()}
              onChange={(e) => setAllDay(e.currentTarget.checked)}
              style={{ 'accent-color': color(), width: '15px', height: '15px', cursor: 'pointer' }}
            />
            <Clock size={14} color={allDay() ? 'var(--text-muted)' : color()} />
            <span>Wydarzenie całodniowe (bez konkretnych godzin)</span>
          </label>

          <Show when={!allDay()}>
            <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px' }}>
              <div class="form-group">
                <label class="form-label">Od godziny</label>
                <input
                  type="time"
                  class="form-input"
                  value={startTime()}
                  onInput={(e) => setStartTime(e.currentTarget.value)}
                  required={!allDay()}
                />
              </div>
              <div class="form-group">
                <label class="form-label">Do godziny</label>
                <input
                  type="time"
                  class="form-input"
                  value={endTime()}
                  onInput={(e) => setEndTime(e.currentTarget.value)}
                  required={!allDay()}
                />
              </div>
            </div>
          </Show>
        </div>

        {/* Typ wydarzenia */}
        <div class="form-group">
          <label class="form-label">
            <Tag size={12} />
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

        {/* Projekt + Lokalizacja */}
        <div style={{ display: 'grid', 'grid-template-columns': '1fr 1fr', gap: '12px' }}>
          <div class="form-group">
            <label class="form-label">
              <Briefcase size={12} />
              Powiązany projekt
            </label>
            <select
              class="form-select"
              value={projectId()}
              onChange={(e) => setProjectId(e.currentTarget.value)}
            >
              <option value="">(Wydarzenie ogólne / osobiste)</option>
              <For each={props.projects}>
                {(proj) => <option value={proj.id}>{proj.name}</option>}
              </For>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">
              <MapPin size={12} />
              Sala / Lokalizacja / Link
            </label>
            <input
              type="text"
              class="form-input"
              placeholder="np. Sala C-13 / Zoom..."
              value={location()}
              onInput={(e) => setLocation(e.currentTarget.value)}
            />
          </div>
        </div>

        <div class="form-group">
          <label class="form-label">
            <AlignLeft size={12} />
            Notatki / Opis
          </label>
          <textarea
            class="form-textarea"
            rows={2}
            placeholder="Dodatkowe informacje, agenda, materiały..."
            value={description()}
            onInput={(e) => setDescription(e.currentTarget.value)}
          />
        </div>

        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-top': '4px' }}>
          <div>
            <Show when={props.editingEvent && props.onDelete}>
              <button
                type="button"
                class="btn btn-secondary"
                style={{ color: '#f87171', 'border-color': 'rgba(239, 68, 68, 0.35)' }}
                onClick={handleDelete}
              >
                <Trash2 size={14} />
                Usuń
              </button>
            </Show>
          </div>

          <div style={{ display: 'flex', gap: '10px' }}>
            <button type="button" class="btn btn-secondary" onClick={props.onClose}>
              Anuluj
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              style={{
                background: color(),
                'border-color': color(),
                color: getContrastTextColor(color()),
              }}
            >
              {props.editingEvent ? 'Zapisz zmiany' : 'Zapisz wydarzenie'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
