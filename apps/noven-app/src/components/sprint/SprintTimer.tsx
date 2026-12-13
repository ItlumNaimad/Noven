import { type Component, createSignal, createEffect, onMount, onCleanup } from 'solid-js';
import { Clock } from 'lucide-solid';
import { popoutTimerWindow } from '../../stores/timerStore';
import { parseLocalDate } from '../../utils/dateLocal';

interface SprintTimerProps {
  endDate: string;
  startDate?: string;
  compact?: boolean;
  sprintId?: string;
}

export const SprintTimer: Component<SprintTimerProps> = (props) => {
  const [timeLeft, setTimeLeft] = createSignal({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    isExpired: false,
    progress: 0,
  });

  const calculateTime = () => {
    const parsedEnd = parseLocalDate(props.endDate);
    let end: number;
    if (parsedEnd) {
      parsedEnd.setHours(23, 59, 59, 999);
      end = parsedEnd.getTime();
    } else {
      end = new Date(props.endDate).getTime();
    }
    const now = Date.now();
    const diff = end - now;

    let progress = 0;
    if (props.startDate) {
      const parsedStart = parseLocalDate(props.startDate);
      const start = parsedStart ? parsedStart.getTime() : new Date(props.startDate).getTime();
      const total = end - start;
      if (total > 0) {
        const elapsed = now - start;
        progress = Math.min(100, Math.max(0, (elapsed / total) * 100));
      }
    }

    if (diff <= 0) {
      setTimeLeft({
        days: 0,
        hours: 0,
        minutes: 0,
        seconds: 0,
        isExpired: true,
        progress: 100,
      });
      return;
    }

    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    setTimeLeft({
      days,
      hours,
      minutes,
      seconds,
      isExpired: false,
      progress: Math.round(progress),
    });
  };

  let interval: any;
  createEffect(() => {
    props.startDate;
    props.endDate;
    props.sprintId;
    calculateTime();
  });

  onMount(() => {
    calculateTime();
    interval = setInterval(calculateTime, 1000);
  });
  onCleanup(() => {
    if (interval) clearInterval(interval);
  });

  return (
    <div class={`sprint-timer-badge ${timeLeft().isExpired ? 'expired' : ''} ${props.compact ? 'compact' : ''}`}>
      <span class="timer-icon" style="display: inline-flex; align-items: center;"><Clock size={14} /></span>
      {timeLeft().isExpired ? (
        <span class="timer-text expired-text">Sprint zakończony (upłynął termin)</span>
      ) : (
        <span class="timer-text">
          Pozostało: <strong>{timeLeft().days}d {timeLeft().hours}h {timeLeft().minutes}m {timeLeft().seconds}s</strong>
        </span>
      )}
      {!props.compact && props.startDate && (
        <div class="timer-progress-track" title={`Upłynęło ${timeLeft().progress}% czasu sprintu`}>
          <div class="timer-progress-bar" style={{ width: `${timeLeft().progress}%` }}></div>
        </div>
      )}
      <button
        type="button"
        class="btn btn-secondary"
        style="padding: 2px 6px; font-size: 10px; margin-left: 8px; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px;"
        onClick={(e) => {
          e.stopPropagation();
          popoutTimerWindow('sprint', props.sprintId);
        }}
        title="Odczep zegar sprintu na pulpit (zawsze na wierzchu)"
      >
        <span>⧉</span>
        <span>Na pulpit</span>
      </button>
    </div>
  );
};
