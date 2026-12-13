import { createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { soundService, type SoundType } from '../services/soundService';
import { toastStore } from '../services/toastStore';

export type PomodoroMode = 'work' | 'short_break' | 'long_break';

export const POMODORO_TIMES: Record<PomodoroMode, number> = {
  work: 25 * 60,
  short_break: 5 * 60,
  long_break: 15 * 60,
};

export const [pomodoroMode, setPomodoroMode] = createSignal<PomodoroMode>('work');
export const [pomodoroTimeLeft, setPomodoroTimeLeft] = createSignal<number>(POMODORO_TIMES.work);
export const [isPomodoroRunning, setIsPomodoroRunning] = createSignal<boolean>(false);
export const [isInAppTimerOpen, setIsInAppTimerOpenState] = createSignal<boolean>(
  localStorage.getItem('noven_inapp_timer_open') === 'true'
);

export function setIsInAppTimerOpen(open: boolean | ((prev: boolean) => boolean)) {
  const next = typeof open === 'function' ? open(isInAppTimerOpen()) : open;
  setIsInAppTimerOpenState(next);
  localStorage.setItem('noven_inapp_timer_open', String(next));
}
export const [selectedTaskId, setSelectedTaskId] = createSignal<string>('');
export const [selectedTaskTitle, setSelectedTaskTitle] = createSignal<string>('');

// Dźwięk powiadomień
export const [pomodoroSoundEnabled, setPomodoroSoundEnabledState] = createSignal<boolean>(
  localStorage.getItem('noven_timer_sound_enabled') !== 'false'
);
export const [pomodoroSoundType, setPomodoroSoundTypeState] = createSignal<SoundType>(
  (localStorage.getItem('noven_timer_sound_type') as SoundType) || 'chime'
);
export const [pomodoroSoundVolume, setPomodoroSoundVolumeState] = createSignal<number>(
  parseFloat(localStorage.getItem('noven_timer_sound_vol') || '0.5')
);

export const [customSoundFileName, setCustomSoundFileName] = createSignal<string>(
  soundService.getCustomSoundName() || ''
);

export function saveCustomSound(dataUrl: string, fileName: string) {
  soundService.setCustomSound(dataUrl, fileName);
  setCustomSoundFileName(fileName);
  updateSoundSettings(pomodoroSoundEnabled(), 'custom', pomodoroSoundVolume());
}

export function removeCustomSound() {
  soundService.clearCustomSound();
  setCustomSoundFileName('');
  if (pomodoroSoundType() === 'custom') {
    updateSoundSettings(pomodoroSoundEnabled(), 'chime', pomodoroSoundVolume());
  }
}

export function updateSoundSettings(enabled: boolean, type: SoundType, volume: number) {
  setPomodoroSoundEnabledState(enabled);
  setPomodoroSoundTypeState(type);
  setPomodoroSoundVolumeState(volume);
  localStorage.setItem('noven_timer_sound_enabled', String(enabled));
  localStorage.setItem('noven_timer_sound_type', type);
  localStorage.setItem('noven_timer_sound_vol', String(volume));
}

export function previewTimerSound() {
  soundService.playTimerFinished(pomodoroSoundType(), pomodoroSoundVolume());
}

// Unikalny identyfikator instancji okna do eliminacji pętli self-echo
const INSTANCE_ID = Math.random().toString(36).substring(2, 9);
let intervalId: any = null;
let targetEndTime: number | null = null;


function broadcastState(overrideTime?: number) {
  try {
    emit('noven-timer-sync', {
      senderId: INSTANCE_ID,
      mode: pomodoroMode(),
      timeLeft: typeof overrideTime === 'number' ? overrideTime : pomodoroTimeLeft(),
      isRunning: isPomodoroRunning(),
      targetEndTime: targetEndTime,
    });
  } catch {
    // Poza środowiskiem Tauri
  }
}

// Inicjalizacja nasłuchiwania zdarzeń między oknami Tauri
try {
  listen<any>('noven-timer-sync', (event) => {
    const payload = event.payload || {};
    // IGNORUJEMY ZDARZENIA Z TEGO SAMEGO OKNA (Brak pętli cofania sekund)
    if (payload.senderId === INSTANCE_ID) return;

    const { mode, timeLeft, isRunning, targetEndTime: remoteTarget } = payload;
    if (mode && mode !== pomodoroMode()) setPomodoroMode(mode);
    if (typeof timeLeft === 'number') setPomodoroTimeLeft(timeLeft);

    if (typeof isRunning === 'boolean') {
      if (isRunning && !isPomodoroRunning()) {
        targetEndTime = remoteTarget || (Date.now() + (timeLeft || 0) * 1000);
        runTimerLocal(false);
      } else if (!isRunning && isPomodoroRunning()) {
        pausePomodoro(false);
      }
    }
  });

  listen<any>('noven-timer-action', (event) => {
    const payload = event.payload || {};
    // IGNORUJEMY AKCJE WYSŁANE PRZEZ SAMEGO SIEBIE!
    if (payload.senderId === INSTANCE_ID) return;

    const { action, mode } = payload;
    if (action === 'start') startPomodoro(false);
    else if (action === 'pause') pausePomodoro(false);
    else if (action === 'reset') resetPomodoro(false);
    else if (action === 'switch' && mode) switchPomodoroMode(mode, false);
  });

  // Nowe okno żąda natychmiastowej synchronizacji od aktywnego okna
  listen<any>('noven-timer-request-sync', (event) => {
    const payload = event.payload || {};
    if (payload.senderId === INSTANCE_ID) return;
    broadcastState();
  });
} catch {
  // Przeglądarka bez IPC
}

export function requestTimerSync() {
  try {
    emit('noven-timer-request-sync', { senderId: INSTANCE_ID });
  } catch {}
}

function runTimerLocal(notifyOthers: boolean = true) {
  if (intervalId) clearInterval(intervalId);
  setIsPomodoroRunning(true);

  if (!targetEndTime) {
    targetEndTime = Date.now() + pomodoroTimeLeft() * 1000;
  }

  intervalId = setInterval(() => {
    if (!targetEndTime) return;
    const now = Date.now();
    const remaining = Math.max(0, Math.ceil((targetEndTime - now) / 1000));
    setPomodoroTimeLeft(remaining);

    if (remaining <= 0) {
      pausePomodoro(true);
      if (pomodoroSoundEnabled()) {
        soundService.playTimerFinished(pomodoroSoundType(), pomodoroSoundVolume());
      }

      if (pomodoroMode() === 'work') {
        const taskId = selectedTaskId();
        if (taskId) {
          const hours = 25 / 60; // 0.42h
          invoke('log_task_work', { taskId, hours })
            .then(() => {
              toastStore.success(`Zaksięgowano 25 min pracy do zadania #${taskId.slice(0, 4)}`);
            })
            .catch((e) => console.error('Failed to log work to task:', e));
        }
        toastStore.info('Sesja Pomodoro ukończona! Czas na przerwę.');
      } else {
        toastStore.info('Koniec przerwy. Czas wrócić do pracy!');
      }

      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Noven Pomodoro', {
          body: pomodoroMode() === 'work' ? 'Czas na przerwę!' : 'Koniec przerwy, wracamy do pracy!',
        });
      }
      targetEndTime = null;
      return;
    }
  }, 500);

  if (notifyOthers) {
    try { emit('noven-timer-action', { action: 'start', senderId: INSTANCE_ID }); } catch {}
    broadcastState();
  }
}

export function startPomodoro(notifyOthers: any = true) {
  const shouldNotify = typeof notifyOthers === 'boolean' ? notifyOthers : true;
  if (isPomodoroRunning()) return;

  targetEndTime = Date.now() + pomodoroTimeLeft() * 1000;
  runTimerLocal(shouldNotify);
}

export function pausePomodoro(notifyOthers: any = true) {
  const shouldNotify = typeof notifyOthers === 'boolean' ? notifyOthers : true;
  setIsPomodoroRunning(false);
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  targetEndTime = null;

  if (shouldNotify) {
    try { emit('noven-timer-action', { action: 'pause', senderId: INSTANCE_ID }); } catch {}
    broadcastState();
  }
}

export function switchPomodoroMode(mode: PomodoroMode, notifyOthers: any = true) {
  const shouldNotify = typeof notifyOthers === 'boolean' ? notifyOthers : true;
  pausePomodoro(false);
  setPomodoroMode(mode);
  const newTime = POMODORO_TIMES[mode];
  setPomodoroTimeLeft(newTime);
  targetEndTime = null;

  if (shouldNotify) {
    try { emit('noven-timer-action', { action: 'switch', mode, senderId: INSTANCE_ID }); } catch {}
  }
  broadcastState(newTime);
}

export function resetPomodoro(notifyOthers: any = true) {
  const shouldNotify = typeof notifyOthers === 'boolean' ? notifyOthers : true;
  pausePomodoro(false);
  const resetTime = POMODORO_TIMES[pomodoroMode()];
  setPomodoroTimeLeft(resetTime);
  targetEndTime = null;

  if (shouldNotify) {
    try { emit('noven-timer-action', { action: 'reset', senderId: INSTANCE_ID }); } catch {}
  }
  broadcastState(resetTime);
}

export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export async function popoutTimerWindow(timerType: 'pomodoro' | 'sprint', sprintId?: string) {
  try {
    await invoke('open_timer_window', {
      timerType,
      sprintId: sprintId || null,
    });
  } catch (err) {
    console.error('Failed to open detached timer window:', err);
  }
}

export async function closeTimerWindow(timerType: 'pomodoro' | 'sprint') {
  try {
    await invoke('close_timer_window', { timerType });
  } catch (err) {
    console.error('Failed to close detached timer window:', err);
  }
}
