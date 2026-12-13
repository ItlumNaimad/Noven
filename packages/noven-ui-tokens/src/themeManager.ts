import { ACCENT_PRESETS, THEMES, type ThemeAppearanceOptions } from './themes.ts';

export interface ThemeAppearanceInput {
  theme?: string;
  accent_color?: string;
  font_size_base?: number;
  animations_enabled?: boolean;
}

const STORAGE_THEME_KEY = 'noven_active_theme';
const STORAGE_ACCENT_KEY = 'noven_active_accent';
const STORAGE_FONT_SIZE_KEY = 'noven_font_size_base';
const STORAGE_ANIMATIONS_KEY = 'noven_animations_enabled';

function hexToRgba(hex: string, alpha: number): string | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getStorageItem(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setStorageItem(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage failures in restricted contexts
  }
}

export const themeManager = {
  applyTheme(themeId: string, accentColor?: string, options?: ThemeAppearanceOptions) {
    const theme = THEMES[themeId] || THEMES.dark;
    const activeAccent = accentColor || this.getCurrentAccent();
    const preset = ACCENT_PRESETS.find((p) => p.color.toLowerCase() === activeAccent.toLowerCase());

    const color = activeAccent;
    const hover = preset ? preset.hover : activeAccent;
    const subtle = preset ? preset.subtle : hexToRgba(color, 0.15) || 'rgba(99, 102, 241, 0.15)';
    const border = hexToRgba(color, 0.38) || 'rgba(99, 102, 241, 0.38)';

    if (typeof document !== 'undefined' && document.documentElement) {
      const root = document.documentElement;

      for (const [prop, val] of Object.entries(theme.colors)) {
        root.style.setProperty(prop, val);
      }

      root.style.setProperty('--accent', color);
      root.style.setProperty('--accent-hover', hover);
      root.style.setProperty('--accent-subtle', subtle);
      root.style.setProperty('--accent-border', border);
      root.style.setProperty('--border-focus', color);
      root.style.setProperty('--sidebar-icon-active', color);
      root.style.setProperty('--chart-primary', color);

      root.style.colorScheme = theme.type;
      root.setAttribute('data-theme', theme.id);
    }

    setStorageItem(STORAGE_THEME_KEY, theme.id);
    setStorageItem(STORAGE_ACCENT_KEY, color);

    if (options?.fontSizeBase !== undefined) {
      this.applyFontSize(options.fontSizeBase);
    }
    if (options?.animationsEnabled !== undefined) {
      this.applyAnimations(options.animationsEnabled);
    }
  },

  applyFontSize(fontSizeBase: number) {
    const parsed = Number(fontSizeBase);
    const clamped = Number.isFinite(parsed) ? Math.min(20, Math.max(10, Math.round(parsed))) : 14;
    if (typeof document !== 'undefined' && document.documentElement) {
      const root = document.documentElement;
      root.style.setProperty('--font-size-base', `${clamped}px`);
      root.style.fontSize = `${clamped}px`;
      if (document.body) {
        document.body.style.fontSize = `${clamped}px`;
      }
    }
    setStorageItem(STORAGE_FONT_SIZE_KEY, String(clamped));
  },

  applyAnimations(enabled: boolean) {
    const isEnabled = enabled !== false;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.dataset.animations = isEnabled ? 'true' : 'false';
    }
    setStorageItem(STORAGE_ANIMATIONS_KEY, String(isEnabled));
  },

  applyAppearance(appearance: ThemeAppearanceInput) {
    this.applyTheme(
      appearance.theme ?? this.getCurrentTheme(),
      appearance.accent_color ?? this.getCurrentAccent(),
      {
        fontSizeBase: appearance.font_size_base,
        animationsEnabled: appearance.animations_enabled,
      }
    );
  },

  getCurrentTheme(): string {
    return getStorageItem(STORAGE_THEME_KEY) || 'dark';
  },

  getCurrentAccent(): string {
    return getStorageItem(STORAGE_ACCENT_KEY) || '#6366f1';
  },

  getCurrentFontSizeBase(): number {
    const raw = getStorageItem(STORAGE_FONT_SIZE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 14;
    return Number.isFinite(parsed) ? Math.min(20, Math.max(10, parsed)) : 14;
  },

  getAnimationsEnabled(): boolean {
    return getStorageItem(STORAGE_ANIMATIONS_KEY) !== 'false';
  },

  initTheme() {
    const savedTheme = this.getCurrentTheme();
    const savedAccent = this.getCurrentAccent();
    const savedFontSize = this.getCurrentFontSizeBase();
    const savedAnimations = this.getAnimationsEnabled();
    this.applyTheme(savedTheme, savedAccent, {
      fontSizeBase: savedFontSize,
      animationsEnabled: savedAnimations,
    });
  },
};
