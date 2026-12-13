// Web Audio API Sound Generator for Noven Timers & Alerts
// Synthesizes pleasant chimes without external audio asset dependencies

export type SoundType = 'chime' | 'crystal' | 'digital' | 'custom';

const CUSTOM_SOUND_KEY = 'noven_timer_custom_sound_data';
const CUSTOM_SOUND_NAME_KEY = 'noven_timer_custom_sound_name';

class SoundService {
  private audioCtx: AudioContext | null = null;
  private currentAudioElement: HTMLAudioElement | null = null;

  public getCustomSoundData(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(CUSTOM_SOUND_KEY);
  }

  public getCustomSoundName(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(CUSTOM_SOUND_NAME_KEY);
  }

  public setCustomSound(dataUrl: string, fileName: string) {
    if (typeof window === 'undefined') return;
    localStorage.setItem(CUSTOM_SOUND_KEY, dataUrl);
    localStorage.setItem(CUSTOM_SOUND_NAME_KEY, fileName);
  }

  public clearCustomSound() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(CUSTOM_SOUND_KEY);
    localStorage.removeItem(CUSTOM_SOUND_NAME_KEY);
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  public playTimerFinished(soundType: SoundType = 'chime', volume: number = 0.5) {
    const clampedVol = Math.max(0, Math.min(1, volume));
    if (clampedVol === 0) return;

    if (soundType === 'custom') {
      const customData = this.getCustomSoundData();
      if (customData) {
        try {
          if (this.currentAudioElement) {
            this.currentAudioElement.pause();
            this.currentAudioElement = null;
          }
          const audio = new Audio(customData);
          audio.volume = clampedVol;
          this.currentAudioElement = audio;
          audio.play().catch((err) => {
            console.warn('Nie udało się odtworzyć niestandardowego dźwięku, powrót do domyślnego:', err);
            const ctx = this.getContext();
            if (ctx) this.playWarmChime(ctx, ctx.currentTime, clampedVol);
          });
          return;
        } catch (e) {
          console.error('Błąd inicjalizacji audio:', e);
        }
      }
    }

    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    switch (soundType) {
      case 'crystal':
        this.playCrystalChime(ctx, now, clampedVol);
        break;
      case 'digital':
        this.playDigitalImpulse(ctx, now, clampedVol);
        break;
      case 'chime':
      case 'custom':
      default:
        this.playWarmChime(ctx, now, clampedVol);
        break;
    }
  }

  // Ciepły, łagodny trójdźwięk (F5 -> A5 -> C6)
  private playWarmChime(ctx: AudioContext, start: number, volume: number) {
    const freqs = [698.46, 880.0, 1046.5]; // F5, A5, C6
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start + idx * 0.12);

      gain.gain.setValueAtTime(0.001, start + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.35 * volume, start + idx * 0.12 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.12 + 0.9);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start + idx * 0.12);
      osc.stop(start + idx * 0.12 + 0.95);
    });
  }

  // Krystaliczny, wyrazisty gong (A5 harmonics)
  private playCrystalChime(ctx: AudioContext, start: number, volume: number) {
    const freqs = [880.0, 1318.51, 1760.0];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime((0.3 / (idx + 1)) * volume, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.2);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 1.25);
    });
  }

  // Nowoczesny impuls techniczny (2 krótkie dźwięki)
  private playDigitalImpulse(ctx: AudioContext, start: number, volume: number) {
    const notes = [587.33, 880.0]; // D5 -> A5
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start + idx * 0.09);

      gain.gain.setValueAtTime(0.001, start + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.4 * volume, start + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + idx * 0.09 + 0.22);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start + idx * 0.09);
      osc.stop(start + idx * 0.09 + 0.25);
    });
  }
}

export const soundService = new SoundService();
