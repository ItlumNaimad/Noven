import type { AppearanceSettings } from '../types/settings';

export interface ThemeDefinition {
  id: string;
  name: string;
  type: 'dark' | 'light';
  colors: Record<string, string>;
}

export interface AccentColorPreset {
  id: string;
  name: string;
  color: string;
  hover: string;
  subtle: string;
}

export interface ThemeAppearanceOptions {
  fontSizeBase?: number;
  animationsEnabled?: boolean;
}

export const ACCENT_PRESETS: AccentColorPreset[] = [
  { id: 'indigo', name: 'Indygo', color: '#6366f1', hover: '#818cf8', subtle: 'rgba(99, 102, 241, 0.15)' },
  { id: 'emerald', name: 'Szmaragd', color: '#10b981', hover: '#34d399', subtle: 'rgba(16, 185, 129, 0.15)' },
  { id: 'amber', name: 'Bursztyn', color: '#f59e0b', hover: '#fbbf24', subtle: 'rgba(245, 158, 11, 0.15)' },
  { id: 'rose', name: 'Róża', color: '#f43f5e', hover: '#fb7185', subtle: 'rgba(244, 63, 94, 0.15)' },
  { id: 'sky', name: 'Lazurowy', color: '#0ea5e9', hover: '#38bdf8', subtle: 'rgba(14, 165, 233, 0.15)' },
  { id: 'violet', name: 'Fiolet', color: '#8b5cf6', hover: '#a78bfa', subtle: 'rgba(139, 92, 246, 0.15)' },
];

export const THEMES: Record<string, ThemeDefinition> = {
  dark: {
    id: 'dark',
    name: 'Noven Dark',
    type: 'dark',
    colors: {
      '--bg-primary': '#131316',
      '--bg-secondary': '#1f1f22',
      '--bg-tertiary': '#252532',
      '--bg-hover': '#2a2a2d',
      '--bg-active': '#353438',
      '--bg-overlay': 'rgba(0, 0, 0, 0.78)',
      '--text-primary': '#e4e1e6',
      '--text-secondary': '#c7c4d7',
      '--text-muted': '#908fa0',
      '--text-inverse': '#131316',
      '--border': '#2a2a3a',
      '--border-subtle': 'rgba(255, 255, 255, 0.08)',
      '--sidebar-bg': '#0a0a10',
      '--sidebar-icon-bg': '#1f1f22',
      '--kanban-bg': '#12121a',
      '--kanban-column-bg': 'rgba(16, 16, 23, 0.88)',
      '--kanban-card-bg': '#252532',
      '--kanban-card-hover': '#2e2e42',
      '--editor-bg': '#131316',
      '--editor-gutter': '#1a1a24',
      '--graph-bg': '#0a0a10',
      '--chart-grid': '#2a2a3a',
      '--chart-text': '#9494a8',
      '--surface-glass': 'rgba(16, 16, 23, 0.88)',
      '--surface-glass-strong': 'rgba(16, 16, 23, 0.95)',
      '--surface-elevated': '#1f1f29',
      '--surface-input': 'rgba(11, 11, 16, 0.85)',
      '--surface-dropdown': '#181824',
      '--surface-subtle': 'rgba(255, 255, 255, 0.04)',
      '--surface-hover': 'rgba(255, 255, 255, 0.08)',
      '--grid-line': 'rgba(255, 255, 255, 0.025)',
      '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.3)',
      '--shadow-md': '0 4px 12px rgba(0, 0, 0, 0.4)',
      '--shadow-lg': '0 8px 24px rgba(0, 0, 0, 0.5)',
      '--shadow-xl': '0 16px 48px rgba(0, 0, 0, 0.6)',
      '--shadow-card': '0 12px 32px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
      '--shadow-modal': '0 24px 64px rgba(0, 0, 0, 0.8), 0 0 32px var(--accent-subtle)',
    },
  },
  light: {
    id: 'light',
    name: 'Noven Light',
    type: 'light',
    colors: {
      '--bg-primary': '#f8f9fa',
      '--bg-secondary': '#ffffff',
      '--bg-tertiary': '#f1f3f5',
      '--bg-hover': '#e9ecef',
      '--bg-active': '#dee2e6',
      '--bg-overlay': 'rgba(15, 23, 42, 0.45)',
      '--text-primary': '#0f172a',
      '--text-secondary': '#334155',
      '--text-muted': '#64748b',
      '--text-inverse': '#ffffff',
      '--border': '#cbd5e1',
      '--border-subtle': '#e2e8f0',
      '--sidebar-bg': '#f1f5f9',
      '--sidebar-icon-bg': '#ffffff',
      '--kanban-bg': '#f1f5f9',
      '--kanban-column-bg': 'rgba(255, 255, 255, 0.88)',
      '--kanban-card-bg': '#ffffff',
      '--kanban-card-hover': '#f8fafc',
      '--editor-bg': '#ffffff',
      '--editor-gutter': '#f1f5f9',
      '--graph-bg': '#f8fafc',
      '--chart-grid': '#e2e8f0',
      '--chart-text': '#475569',
      '--surface-glass': 'rgba(255, 255, 255, 0.86)',
      '--surface-glass-strong': 'rgba(255, 255, 255, 0.96)',
      '--surface-elevated': '#ffffff',
      '--surface-input': '#ffffff',
      '--surface-dropdown': '#ffffff',
      '--surface-subtle': 'rgba(15, 23, 42, 0.04)',
      '--surface-hover': 'rgba(15, 23, 42, 0.07)',
      '--grid-line': 'rgba(15, 23, 42, 0.045)',
      '--shadow-sm': '0 1px 2px rgba(15, 23, 42, 0.06)',
      '--shadow-md': '0 4px 12px rgba(15, 23, 42, 0.08)',
      '--shadow-lg': '0 10px 24px rgba(15, 23, 42, 0.12)',
      '--shadow-xl': '0 20px 44px rgba(15, 23, 42, 0.16)',
      '--shadow-card': '0 4px 16px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.05)',
      '--shadow-modal': '0 20px 50px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.06)',
    },
  },
  midnight: {
    id: 'midnight',
    name: 'Noven Midnight (OLED)',
    type: 'dark',
    colors: {
      '--bg-primary': '#000000',
      '--bg-secondary': '#0a0a0f',
      '--bg-tertiary': '#14141d',
      '--bg-hover': '#1c1c28',
      '--bg-active': '#242435',
      '--bg-overlay': 'rgba(0, 0, 0, 0.92)',
      '--text-primary': '#f1f1f5',
      '--text-secondary': '#b4b4ca',
      '--text-muted': '#7a7a96',
      '--text-inverse': '#000000',
      '--border': '#222230',
      '--border-subtle': '#14141f',
      '--sidebar-bg': '#000000',
      '--sidebar-icon-bg': '#0d0d14',
      '--kanban-bg': '#040407',
      '--kanban-column-bg': 'rgba(10, 10, 16, 0.92)',
      '--kanban-card-bg': '#12121b',
      '--kanban-card-hover': '#1a1a28',
      '--editor-bg': '#000000',
      '--editor-gutter': '#0c0c13',
      '--graph-bg': '#000000',
      '--chart-grid': '#1a1a24',
      '--chart-text': '#7a7a96',
      '--surface-glass': 'rgba(8, 8, 13, 0.9)',
      '--surface-glass-strong': 'rgba(10, 10, 16, 0.97)',
      '--surface-elevated': '#12121b',
      '--surface-input': 'rgba(6, 6, 10, 0.92)',
      '--surface-dropdown': '#0e0e16',
      '--surface-subtle': 'rgba(255, 255, 255, 0.035)',
      '--surface-hover': 'rgba(255, 255, 255, 0.07)',
      '--grid-line': 'rgba(255, 255, 255, 0.025)',
      '--shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.5)',
      '--shadow-md': '0 4px 14px rgba(0, 0, 0, 0.65)',
      '--shadow-lg': '0 10px 28px rgba(0, 0, 0, 0.78)',
      '--shadow-xl': '0 20px 56px rgba(0, 0, 0, 0.9)',
      '--shadow-card': '0 12px 32px rgba(0, 0, 0, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
      '--shadow-modal': '0 24px 64px rgba(0, 0, 0, 0.92), 0 0 32px var(--accent-subtle)',
    },
  },
};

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

export const themeManager = {
  applyTheme(themeId: string, accentColor?: string, options?: ThemeAppearanceOptions) {
    const theme = THEMES[themeId] || THEMES.dark;
    const root = document.documentElement;

    // Apply colors
    for (const [prop, val] of Object.entries(theme.colors)) {
      root.style.setProperty(prop, val);
    }

    // Apply accent
    const activeAccent = accentColor || this.getCurrentAccent();
    const preset = ACCENT_PRESETS.find((p) => p.color.toLowerCase() === activeAccent.toLowerCase());

    const color = activeAccent;
    const hover = preset ? preset.hover : activeAccent;
    const subtle = preset ? preset.subtle : hexToRgba(color, 0.15) || 'rgba(99, 102, 241, 0.15)';
    const border = hexToRgba(color, 0.38) || 'rgba(99, 102, 241, 0.38)';

    root.style.setProperty('--accent', color);
    root.style.setProperty('--accent-hover', hover);
    root.style.setProperty('--accent-subtle', subtle);
    root.style.setProperty('--accent-border', border);
    root.style.setProperty('--border-focus', color);
    root.style.setProperty('--sidebar-icon-active', color);
    root.style.setProperty('--chart-primary', color);

    root.style.colorScheme = theme.type;
    root.setAttribute('data-theme', theme.id);
    localStorage.setItem(STORAGE_THEME_KEY, theme.id);
    localStorage.setItem(STORAGE_ACCENT_KEY, color);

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
    const root = document.documentElement;
    root.style.setProperty('--font-size-base', `${clamped}px`);
    root.style.fontSize = `${clamped}px`;
    if (document.body) {
      document.body.style.fontSize = `${clamped}px`;
    }
    localStorage.setItem(STORAGE_FONT_SIZE_KEY, String(clamped));
  },

  applyAnimations(enabled: boolean) {
    const isEnabled = enabled !== false;
    document.documentElement.dataset.animations = isEnabled ? 'true' : 'false';
    localStorage.setItem(STORAGE_ANIMATIONS_KEY, String(isEnabled));
  },

  applyAppearance(appearance: Partial<Pick<AppearanceSettings, 'theme' | 'accent_color' | 'font_size_base' | 'animations_enabled'>>) {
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
    return localStorage.getItem(STORAGE_THEME_KEY) || 'dark';
  },

  getCurrentAccent(): string {
    return localStorage.getItem(STORAGE_ACCENT_KEY) || '#6366f1';
  },

  getCurrentFontSizeBase(): number {
    const raw = localStorage.getItem(STORAGE_FONT_SIZE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 14;
    return Number.isFinite(parsed) ? Math.min(20, Math.max(10, parsed)) : 14;
  },

  getAnimationsEnabled(): boolean {
    return localStorage.getItem(STORAGE_ANIMATIONS_KEY) !== 'false';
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
