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
      '--bg-overlay': 'rgba(0, 0, 0, 0.8)',
      '--text-primary': '#e4e1e6',
      '--text-secondary': '#c7c4d7',
      '--text-muted': '#908fa0',
      '--text-inverse': '#131316',
      '--border': '#2a2a3a',
      '--border-subtle': '#1f1f2e',
      '--sidebar-bg': '#0a0a10',
      '--sidebar-icon-bg': '#1f1f22',
      '--kanban-bg': '#12121a',
      '--kanban-column-bg': '#1a1a24',
      '--kanban-card-bg': '#252532',
      '--kanban-card-hover': '#2e2e42',
      '--editor-bg': '#131316',
      '--editor-gutter': '#1a1a24',
      '--graph-bg': '#0a0a10',
      '--chart-grid': '#2a2a3a',
      '--chart-text': '#9494a8',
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
      '--bg-overlay': 'rgba(0, 0, 0, 0.5)',
      '--text-primary': '#1e293b',
      '--text-secondary': '#475569',
      '--text-muted': '#64748b',
      '--text-inverse': '#ffffff',
      '--border': '#e2e8f0',
      '--border-subtle': '#edf2f7',
      '--sidebar-bg': '#f1f5f9',
      '--sidebar-icon-bg': '#ffffff',
      '--kanban-bg': '#f8fafc',
      '--kanban-column-bg': '#e2e8f0',
      '--kanban-card-bg': '#ffffff',
      '--kanban-card-hover': '#f1f5f9',
      '--editor-bg': '#ffffff',
      '--editor-gutter': '#f1f5f9',
      '--graph-bg': '#f8fafc',
      '--chart-grid': '#e2e8f0',
      '--chart-text': '#64748b',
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
      '--text-secondary': '#a6a6bc',
      '--text-muted': '#6f6f88',
      '--text-inverse': '#000000',
      '--border': '#1a1a24',
      '--border-subtle': '#12121a',
      '--sidebar-bg': '#000000',
      '--sidebar-icon-bg': '#0d0d14',
      '--kanban-bg': '#050508',
      '--kanban-column-bg': '#0c0c13',
      '--kanban-card-bg': '#14141d',
      '--kanban-card-hover': '#1e1e2c',
      '--editor-bg': '#000000',
      '--editor-gutter': '#0c0c13',
      '--graph-bg': '#000000',
      '--chart-grid': '#1a1a24',
      '--chart-text': '#6f6f88',
    },
  },
};

const STORAGE_THEME_KEY = 'noven_active_theme';
const STORAGE_ACCENT_KEY = 'noven_active_accent';

export const themeManager = {
  applyTheme(themeId: string, accentColor?: string) {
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
    const subtle = preset ? preset.subtle : 'rgba(99, 102, 241, 0.15)';

    root.style.setProperty('--accent', color);
    root.style.setProperty('--accent-hover', hover);
    root.style.setProperty('--accent-subtle', subtle);
    root.style.setProperty('--border-focus', color);
    root.style.setProperty('--sidebar-icon-active', color);

    root.style.colorScheme = theme.type;
    root.setAttribute('data-theme', theme.id);
    localStorage.setItem(STORAGE_THEME_KEY, theme.id);
    localStorage.setItem(STORAGE_ACCENT_KEY, color);
  },

  getCurrentTheme(): string {
    return localStorage.getItem(STORAGE_THEME_KEY) || 'dark';
  },

  getCurrentAccent(): string {
    return localStorage.getItem(STORAGE_ACCENT_KEY) || '#6366f1';
  },

  initTheme() {
    const savedTheme = this.getCurrentTheme();
    const savedAccent = this.getCurrentAccent();
    this.applyTheme(savedTheme, savedAccent);
  },
};
