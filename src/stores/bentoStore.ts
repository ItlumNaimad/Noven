import { createSignal } from 'solid-js';

export type WidgetId =
  | 'sprint_hub'
  | 'priority_atoms'
  | 'notes_crystallization'
  | 'telemetry_prism'
  | 'projects_launcher'
  | 'zen_clock'
  | 'mini_graph';

export type WidgetTheme = 'amber' | 'indigo' | 'cyan' | 'emerald' | 'purple';

export type BackgroundMode = 'threejs' | 'shader' | 'graph' | 'black';

export type CockpitMode = 'cockpit' | 'projects' | 'zen';
export type LayoutType = 'canvas' | 'grid';

export interface BentoWidgetConfig {
  id: WidgetId;
  title: string;
  subtitle: string;
  enabled: boolean;
  collapsed?: boolean;
  colSpan: 3 | 4 | 6 | 8 | 12; // 12-kolumnowa siatka
  rowSpan: 1 | 2;
  theme: WidgetTheme;
  order: number;
  // Swobodne współrzędne i wymiary na kanwie (w pikselach):
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex?: number;
}

export interface BentoLayoutPreset {
  id: string;
  name: string;
  isCustom?: boolean;
  mode: CockpitMode;
  layoutType?: LayoutType; // 'canvas' (swobodne przesuwanie i zmiana rozmiaru) | 'grid' (siatka 12-kolumnowa)
  snapToGrid?: boolean; // przyciąganie do siatki np. 20px
  backgroundMode: BackgroundMode;
  widgets: BentoWidgetConfig[];
}

export const DEFAULT_WIDGETS: BentoWidgetConfig[] = [
  {
    id: 'sprint_hub',
    title: 'Iskra: Sprint Hub',
    subtitle: 'Aktywny Sprint & Burndown',
    enabled: true,
    collapsed: false,
    colSpan: 4,
    rowSpan: 2,
    theme: 'amber',
    order: 0,
    x: 32,
    y: 24,
    width: 490,
    height: 430,
    zIndex: 1,
  },
  {
    id: 'priority_atoms',
    title: 'Atomy Zadań',
    subtitle: 'Priorytety na Dziś',
    enabled: true,
    collapsed: false,
    colSpan: 4,
    rowSpan: 2,
    theme: 'indigo',
    order: 1,
    x: 546,
    y: 24,
    width: 490,
    height: 430,
    zIndex: 2,
  },
  {
    id: 'notes_crystallization',
    title: 'Krystalizacja (.nvt)',
    subtitle: 'Aktywne Dokumenty',
    enabled: true,
    collapsed: false,
    colSpan: 4,
    rowSpan: 1,
    theme: 'cyan',
    order: 2,
    x: 1060,
    y: 24,
    width: 490,
    height: 260,
    zIndex: 3,
  },
  {
    id: 'telemetry_prism',
    title: 'Pryzmat Telemetria',
    subtitle: 'Velocity & Dług Techniczny',
    enabled: true,
    collapsed: false,
    colSpan: 4,
    rowSpan: 1,
    theme: 'emerald',
    order: 3,
    x: 1060,
    y: 308,
    width: 490,
    height: 270,
    zIndex: 4,
  },
  {
    id: 'projects_launcher',
    title: 'Katalizator: Projekty',
    subtitle: 'Węzły Projektowe & Szybki Start',
    enabled: true,
    collapsed: false,
    colSpan: 12,
    rowSpan: 1,
    theme: 'cyan',
    order: 4,
    x: 32,
    y: 478,
    width: 1004,
    height: 260,
    zIndex: 5,
  },
  {
    id: 'zen_clock',
    title: 'Zegar Zen & Focus HUD',
    subtitle: 'Czas & Komendy AST',
    enabled: false,
    collapsed: false,
    colSpan: 6,
    rowSpan: 1,
    theme: 'indigo',
    order: 5,
    x: 1060,
    y: 602,
    width: 490,
    height: 240,
    zIndex: 6,
  },
  {
    id: 'mini_graph',
    title: 'Graf Wiedzy',
    subtitle: 'Szybki Podgląd Relacji',
    enabled: false,
    collapsed: false,
    colSpan: 6,
    rowSpan: 1,
    theme: 'purple',
    order: 6,
    x: 32,
    y: 762,
    width: 1004,
    height: 320,
    zIndex: 7,
  },
];

export const BUILTIN_PRESETS: BentoLayoutPreset[] = [
  {
    id: 'quantum_cockpit',
    name: 'Centrum Bento Cockpit',
    mode: 'cockpit',
    layoutType: 'grid',
    snapToGrid: true,
    backgroundMode: 'threejs',
    widgets: DEFAULT_WIDGETS.map((w) => ({ ...w })),
  },
  {
    id: 'projects_deck',
    name: 'Projects Deck',
    mode: 'projects',
    backgroundMode: 'threejs',
    widgets: DEFAULT_WIDGETS.map((w) => {
      if (w.id === 'projects_launcher') return { ...w, enabled: true, colSpan: 12 as const, rowSpan: 2 as const };
      if (w.id === 'priority_atoms') return { ...w, enabled: true, colSpan: 6 as const, rowSpan: 1 as const };
      if (w.id === 'sprint_hub') return { ...w, enabled: true, colSpan: 6 as const, rowSpan: 1 as const };
      return { ...w, enabled: false };
    }),
  },
  {
    id: 'zen_focus',
    name: 'Zen Focus Canvas',
    mode: 'zen',
    backgroundMode: 'threejs',
    widgets: DEFAULT_WIDGETS.map((w) => {
      if (w.id === 'zen_clock') return { ...w, enabled: true, colSpan: 12 as const, rowSpan: 1 as const };
      return { ...w, enabled: false };
    }),
  },
  {
    id: 'sprint_focus',
    name: 'Sprint & Atomy Focus',
    mode: 'cockpit',
    backgroundMode: 'shader', // Lżejsza animacja 2D canvas
    widgets: DEFAULT_WIDGETS.map((w) => {
      if (w.id === 'sprint_hub') return { ...w, enabled: true, colSpan: 6 as const, rowSpan: 2 as const };
      if (w.id === 'priority_atoms') return { ...w, enabled: true, colSpan: 6 as const, rowSpan: 2 as const };
      if (w.id === 'telemetry_prism') return { ...w, enabled: true, colSpan: 12 as const, rowSpan: 1 as const };
      return { ...w, enabled: false };
    }),
  },
];

const STORAGE_KEY = 'noven_bento_presets_v1';
const ACTIVE_PRESET_KEY = 'noven_bento_active_preset_id';
const ACTIVE_STATE_KEY = 'noven_bento_active_state_v1';

function loadStoredPresets(): BentoLayoutPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: BentoLayoutPreset[] = JSON.parse(raw);
      const customs = parsed.filter((p) => p.isCustom);
      return [...BUILTIN_PRESETS, ...customs];
    }
  } catch (e) {
    console.error('Failed to load stored bento presets:', e);
  }
  return [...BUILTIN_PRESETS];
}

function loadInitialActivePreset(allPresets: BentoLayoutPreset[]): BentoLayoutPreset {
  try {
    const savedState = localStorage.getItem(ACTIVE_STATE_KEY);
    if (savedState) {
      const parsed: BentoLayoutPreset = JSON.parse(savedState);
      if (parsed && Array.isArray(parsed.widgets)) {
        const enrichedWidgets = parsed.widgets.map((w) => {
          const def = DEFAULT_WIDGETS.find((dw) => dw.id === w.id);
          return {
            ...def,
            ...w,
            x: typeof w.x === 'number' ? w.x : (def?.x ?? 32),
            y: typeof w.y === 'number' ? w.y : (def?.y ?? 24),
            width: typeof w.width === 'number' ? w.width : (def?.width ?? 490),
            height: typeof w.height === 'number' ? w.height : (def?.height ?? 360),
            zIndex: typeof w.zIndex === 'number' ? w.zIndex : (def?.zIndex ?? 1),
          };
        });
        return {
          ...parsed,
          layoutType: parsed.layoutType || 'grid',
          snapToGrid: parsed.snapToGrid ?? true,
          widgets: enrichedWidgets,
        };
      }
    }
    const activeId = localStorage.getItem(ACTIVE_PRESET_KEY);
    if (activeId) {
      const found = allPresets.find((p) => p.id === activeId);
      if (found) return JSON.parse(JSON.stringify(found));
    }
  } catch (e) {
    console.error('Failed to load active preset:', e);
  }
  return JSON.parse(JSON.stringify(BUILTIN_PRESETS[0]));
}

const initialPresets = loadStoredPresets();
export const [presets, setPresets] = createSignal<BentoLayoutPreset[]>(initialPresets);
export const [activePreset, setActivePreset] = createSignal<BentoLayoutPreset>(loadInitialActivePreset(initialPresets));
export const [isCustomizerOpen, setIsCustomizerOpen] = createSignal(false);
export const [isAddPanelDrawerOpen, setIsAddPanelDrawerOpen] = createSignal(false);

function persistPresets(all: BentoLayoutPreset[]) {
  try {
    const customs = all.filter((p) => p.isCustom);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customs));
  } catch (e) {
    console.error('Failed to persist bento presets:', e);
  }
}

export function persistActivePreset(): void {
  try {
    localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(activePreset()));
  } catch (e) {
    console.error('Failed to persist active preset state:', e);
  }
}

export function switchPreset(presetId: string): void {
  const target = presets().find((p) => p.id === presetId);
  if (target) {
    const clone = JSON.parse(JSON.stringify(target));
    setActivePreset(clone);
    persistActivePreset();
    try {
      localStorage.setItem(ACTIVE_PRESET_KEY, presetId);
    } catch (_) {}
  }
}

export function setCockpitMode(mode: CockpitMode): void {
  setActivePreset((curr) => {
    const updated = { ...curr, mode };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function setBackgroundMode(bgMode: BackgroundMode): void {
  setActivePreset((curr) => {
    const updated = { ...curr, backgroundMode: bgMode };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function toggleWidget(id: WidgetId): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, enabled: !w.enabled } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function toggleWidgetVisibility(id: WidgetId): void {
  toggleWidget(id);
}

export function hideWidget(id: WidgetId): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, enabled: false } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function showWidget(id: WidgetId): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, enabled: true } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function cycleWidgetWidth(id: WidgetId): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => {
        if (w.id !== id) return w;
        let nextSpan: 4 | 6 | 12 = 4;
        if (w.colSpan === 4) nextSpan = 6;
        else if (w.colSpan === 6) nextSpan = 12;
        else nextSpan = 4;
        return { ...w, colSpan: nextSpan };
      }),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function toggleWidgetCollapsed(id: WidgetId): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, collapsed: !w.collapsed } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function enableAllWidgets(): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => ({ ...w, enabled: true })),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function updateWidgetConfig(id: WidgetId, patch: Partial<BentoWidgetConfig>): void {
  setActivePreset((curr) => {
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function setLayoutType(layoutType: LayoutType): void {
  setActivePreset((curr) => {
    const updated = { ...curr, layoutType };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function toggleSnapToGrid(): void {
  setActivePreset((curr) => {
    const updated = { ...curr, snapToGrid: !(curr.snapToGrid ?? true) };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function updateWidgetGeometry(
  id: WidgetId,
  geometry: { x?: number; y?: number; width?: number; height?: number; bringToFront?: boolean }
): void {
  setActivePreset((curr) => {
    const maxZ = geometry.bringToFront
      ? Math.max(...curr.widgets.map((w) => w.zIndex || 1), 5) + 1
      : undefined;
    const { bringToFront, ...geom } = geometry;
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) =>
        w.id === id ? { ...w, ...geom, ...(maxZ !== undefined ? { zIndex: maxZ } : {}) } : w
      ),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function bringWidgetToFront(id: WidgetId): void {
  setActivePreset((curr) => {
    const maxZ = Math.max(...curr.widgets.map((w) => w.zIndex || 1), 5);
    const updated = {
      ...curr,
      widgets: curr.widgets.map((w) => (w.id === id ? { ...w, zIndex: maxZ + 1 } : w)),
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function autoArrangeCanvas(): void {
  setActivePreset((curr) => {
    let curX = 32;
    let curY = 24;
    const maxRowWidth = 1560;
    const gap = 24;
    let rowMaxHeight = 0;

    const arranged = curr.widgets.map((w) => {
      if (!w.enabled) return w;
      const width = w.width || (w.colSpan >= 12 ? 1004 : 490);
      const height = w.height || 360;

      if (curX + width > maxRowWidth && curX > 32) {
        curX = 32;
        curY += rowMaxHeight + gap;
        rowMaxHeight = 0;
      }

      const assignedX = curX;
      const assignedY = curY;
      curX += width + gap;
      if (height > rowMaxHeight) {
        rowMaxHeight = height;
      }

      return {
        ...w,
        x: assignedX,
        y: assignedY,
        width,
        height,
      };
    });

    const updated = {
      ...curr,
      widgets: arranged,
    };
    try {
      localStorage.setItem(ACTIVE_STATE_KEY, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  });
}

export function saveCurrentAsCustomPreset(name: string): BentoLayoutPreset {
  const current = activePreset();
  const newPreset: BentoLayoutPreset = {
    ...JSON.parse(JSON.stringify(current)),
    id: `custom_${Date.now()}`,
    name: name.trim() || `Układ ${presets().filter((p) => p.isCustom).length + 1}`,
    isCustom: true,
  };

  const updated = [...presets(), newPreset];
  setPresets(updated);
  setActivePreset(newPreset);
  persistPresets(updated);
  persistActivePreset();
  try {
    localStorage.setItem(ACTIVE_PRESET_KEY, newPreset.id);
  } catch (_) {}

  return newPreset;
}

export function deleteCustomPreset(id: string): void {
  const updated = presets().filter((p) => p.id !== id);
  setPresets(updated);
  persistPresets(updated);

  if (activePreset().id === id) {
    switchPreset('quantum_cockpit');
  }
}

export function resetBentoToDefault(): void {
  const defaultPreset = JSON.parse(JSON.stringify(BUILTIN_PRESETS[0]));
  setActivePreset(defaultPreset);
  persistActivePreset();
  try {
    localStorage.setItem(ACTIVE_PRESET_KEY, defaultPreset.id);
  } catch (_) {}
}

export const bentoStore = {
  presets,
  activePreset,
  isCustomizerOpen,
  setIsCustomizerOpen,
  isAddPanelDrawerOpen,
  setIsAddPanelDrawerOpen,
  persistActivePreset,
  switchPreset,
  setCockpitMode,
  setBackgroundMode,
  toggleWidget,
  toggleWidgetVisibility,
  hideWidget,
  showWidget,
  cycleWidgetWidth,
  toggleWidgetCollapsed,
  enableAllWidgets,
  updateWidgetConfig,
  setLayoutType,
  toggleSnapToGrid,
  updateWidgetGeometry,
  bringWidgetToFront,
  autoArrangeCanvas,
  saveCurrentAsCustomPreset,
  deleteCustomPreset,
  resetBentoToDefault,
};
