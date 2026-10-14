import { type Component, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Sparkles,
  FolderKanban,
  Sliders,
  Plus,
  RotateCcw,
  Trash2,
  Edit,
  FolderOpen,
  X,
  Move,
  LayoutGrid,
  Magnet,
} from 'lucide-solid';
import { GraphCanvas } from '../graph/GraphCanvas';
import { AntigravityCanvas } from './AntigravityCanvas';
import { QuantumVolumetricCanvas } from '../bento/QuantumVolumetricCanvas';
import { BentoCardWrapper } from '../bento/BentoCardWrapper';
import { SprintHubWidget } from '../bento/widgets/SprintHubWidget';
import { PriorityTasksWidget } from '../bento/widgets/PriorityTasksWidget';
import { NotesCrystallizationWidget } from '../bento/widgets/NotesCrystallizationWidget';
import { TelemetryPrismWidget } from '../bento/widgets/TelemetryPrismWidget';
import { ProjectsLauncherWidget } from '../bento/widgets/ProjectsLauncherWidget';
import { ZenClockWidget } from '../bento/widgets/ZenClockWidget';
import { MiniGraphWidget } from '../bento/widgets/MiniGraphWidget';
import { BentoCustomizerModal } from '../bento/BentoCustomizerModal';

import {
  activePreset,
  setCockpitMode,
  setBackgroundMode,
  presets,
  switchPreset,
  isCustomizerOpen,
  setIsCustomizerOpen,
  isAddPanelDrawerOpen,
  setIsAddPanelDrawerOpen,
  resetBentoToDefault,
  cycleWidgetWidth,
  toggleWidgetCollapsed,
  hideWidget,
  toggleWidget,
  enableAllWidgets,
  setLayoutType,
  toggleSnapToGrid,
  autoArrangeCanvas,
  type BentoWidgetConfig,
} from '../../stores/bentoStore';
import type { GraphData, GraphNodeDatum } from '../../types/graph';
import type { Project } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';

interface HomeScreenProps {
  projects?: Project[];
  onNewProject: () => void;
  onSelectProject?: (projectId: string) => void;
  onOpenTab?: (projectId: string, tab: string) => void;
  onOpenNote?: (projectId: string, noteId: string) => void;
  onQuickTask?: () => void;
  onEditProject?: (project: Project) => void;
  onProjectsChange?: () => void;
  onOpenSettings?: () => void;
  onOpenNvtGuide?: () => void;
}

export const HomeScreen: Component<HomeScreenProps> = (props) => {
  const [globalGraph] = createResource(async () => {
    try {
      return await invoke<GraphData>('get_global_graph');
    } catch (e) {
      console.error('Failed to load global graph:', e);
      return { nodes: [], edges: [] };
    }
  });

  const handleNodeClick = (node: GraphNodeDatum) => {
    if (props.onSelectProject && node.project_id) {
      props.onSelectProject(node.project_id);
    }
  };

  const projectList = () => props.projects || [];

  const handleDeleteProject = async (e: MouseEvent, proj: Project) => {
    e.stopPropagation();
    const confirmed = window.prompt(
      `Aby trwale usunąć projekt "${proj.name}", wpisz jego nazwę:`,
      ''
    );
    if (confirmed !== proj.name) {
      if (confirmed !== null) {
        toastStore.info('Anulowano: nazwa nie zgadza się');
      }
      return;
    }
    try {
      await invoke('delete_project', { id: proj.id });
      toastStore.success(`Projekt "${proj.name}" został usunięty`);
      props.onProjectsChange?.();
    } catch (err) {
      toastStore.error(`Błąd usuwania projektu: ${err}`);
    }
  };

  const sortedEnabledWidgets = () => {
    return activePreset()
      .widgets.filter((w) => w.enabled)
      .sort((a, b) => a.order - b.order);
  };

  const isCanvasMode = () => activePreset().layoutType !== 'grid';

  const renderWidgetComponent = (widget: BentoWidgetConfig) => {
    switch (widget.id) {
      case 'sprint_hub':
        return (
          <SprintHubWidget
            projects={projectList()}
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onOpenSprint={(pid) =>
              props.onOpenTab
                ? props.onOpenTab(pid, 'sprints')
                : props.onSelectProject?.(pid)
            }
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'priority_atoms':
        return (
          <PriorityTasksWidget
            projects={projectList()}
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onOpenKanban={(pid) =>
              props.onOpenTab
                ? props.onOpenTab(pid, 'kanban')
                : props.onSelectProject?.(pid)
            }
            onNewTask={props.onQuickTask || props.onNewProject}
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'notes_crystallization':
        return (
          <NotesCrystallizationWidget
            projects={projectList()}
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onOpenNote={(pid, nid) =>
              props.onOpenNote
                ? props.onOpenNote(pid, nid)
                : props.onSelectProject?.(pid)
            }
            onNewNote={props.onQuickTask || props.onNewProject}
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'telemetry_prism':
        return (
          <TelemetryPrismWidget
            projects={projectList()}
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onOpenCharts={(pid) =>
              props.onOpenTab
                ? props.onOpenTab(pid, 'charts')
                : props.onSelectProject?.(pid)
            }
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'projects_launcher':
        return (
          <ProjectsLauncherWidget
            projects={projectList()}
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onSelectProject={(pid) =>
              props.onSelectProject
                ? props.onSelectProject(pid)
                : props.onOpenTab?.(pid, 'kanban')
            }
            onNewProject={props.onNewProject}
            onEditProject={props.onEditProject}
            onDeleteProject={handleDeleteProject}
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'zen_clock':
        return (
          <ZenClockWidget
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      case 'mini_graph':
        return (
          <MiniGraphWidget
            colSpan={widget.colSpan}
            rowSpan={widget.rowSpan}
            collapsed={widget.collapsed}
            onSelectProject={props.onSelectProject}
            onResize={() => cycleWidgetWidth(widget.id)}
            onToggleCollapse={() => toggleWidgetCollapsed(widget.id)}
            onClose={() => {
              hideWidget(widget.id);
              toastStore.info(`Ukryto "${widget.title}". Możesz przywrócić z "+ Dodaj Panel"`);
            }}
          />
        );
      default:
        return null;
    }
  };

  return (
    <div class="home-cockpit-container">
      {/* ==================== 1. TŁO WIZUALNE ==================== */}
      <Show when={activePreset().backgroundMode === 'threejs'}>
        <QuantumVolumetricCanvas opacity={0.88} />
      </Show>

      <Show when={activePreset().backgroundMode === 'shader'}>
        <AntigravityCanvas opacity={0.65} />
      </Show>

      <Show when={activePreset().backgroundMode === 'graph'}>
        <div style={{ position: 'absolute', inset: 0, opacity: 0.65, 'z-index': 1 }}>
          <GraphCanvas
            nodes={globalGraph()?.nodes || []}
            edges={globalGraph()?.edges || []}
            chargeStrength={-280}
            linkDistance={90}
            searchQuery=""
            onNodeClick={handleNodeClick}
          />
        </div>
      </Show>

      {/* Winieta brzegowa */}
      <div class="screen-vignette" />

      {/* Cyber-siatka linii pomocniczych */}
      <div class="cyber-grid-overlay" />

      {/* ==================== 2. GÓRNY SZKLANY DOK / NAWIGACJA ==================== */}
      <header class="bento-top-dock-container">
        <div class="bento-dock-bar">
          {/* Cockpit Mode */}
          <button
            class={`bento-dock-btn ${activePreset().mode === 'cockpit' ? 'active' : ''}`}
            onClick={() => setCockpitMode('cockpit')}
            title="Widok modułowego kokpitu"
          >
            <Sliders style={{ width: '14px', height: '14px', color: '#38bdf8' }} />
            <span>Kokpit</span>
            <Show when={activePreset().mode === 'cockpit'}>
              <span style={{ width: '6px', height: '6px', 'border-radius': '50%', background: '#38bdf8' }} />
            </Show>
          </button>

          {/* Projects Deck */}
          <button
            class={`bento-dock-btn ${activePreset().mode === 'projects' ? 'active' : ''}`}
            onClick={() => setCockpitMode('projects')}
            title="Przestronny widok projektów"
          >
            <FolderKanban style={{ width: '14px', height: '14px', color: '#818cf8' }} />
            <span>Projekty</span>
            <span class="bento-badge indigo">{projectList().length}</span>
          </button>

          {/* Zen Focus */}
          <button
            class={`bento-dock-btn ${activePreset().mode === 'zen' ? 'active' : ''}`}
            onClick={() => setCockpitMode('zen')}
            title="Minimalistyczny tryb skupienia i zegar"
          >
            <Sparkles style={{ width: '14px', height: '14px', color: '#f59e0b' }} />
            <span>Zen Focus</span>
          </button>

          <div class="bento-dock-divider" />

          {/* Przełącznik: Swobodna Canva ↔ Siatka Bento */}
          <button
            class={`bento-dock-btn ${isCanvasMode() ? 'active' : ''}`}
            onClick={() => {
              const next = isCanvasMode() ? 'grid' : 'canvas';
              setLayoutType(next);
              toastStore.info(
                `Przełączono widok: ${
                  next === 'canvas'
                    ? 'Swobodna Canva (przesuwaj i rozciągaj dowolnie)'
                    : 'Ustrukturyzowana Siatka Bento'
                }`
              );
            }}
            title="Przełącz między Swobodną Kanwą (dowolne pozycje i rozmiary) a Ustrukturyzowaną Siatką Bento"
          >
            <Show
              when={isCanvasMode()}
              fallback={
                <>
                  <LayoutGrid style={{ width: '14px', height: '14px', color: '#818cf8' }} />
                  <span>Siatka Bento</span>
                </>
              }
            >
              <Move style={{ width: '14px', height: '14px', color: '#38bdf8' }} />
              <span>Swobodna Canva</span>
            </Show>
          </button>

          {/* Kontrolki specyficzne dla Swobodnej Kanwy */}
          <Show when={isCanvasMode()}>
            {/* Auto-Układ (Auto-Arrange) */}
            <button
              class="bento-dock-btn"
              onClick={() => {
                autoArrangeCanvas();
                toastStore.success('Uporządkowano okna na kanwie');
              }}
              title="Automatycznie rozmieść panele na kanwie bez nakładania się"
            >
              <Sparkles style={{ width: '13px', height: '13px', color: '#fbbf24' }} />
              <span>Uporządkuj</span>
            </button>

            {/* Snap to Grid (20px) */}
            <button
              class={`bento-dock-btn ${activePreset().snapToGrid ?? true ? 'active' : ''}`}
              onClick={() => {
                toggleSnapToGrid();
                toastStore.info(
                  `Przyciąganie do siatki (20px): ${
                    !(activePreset().snapToGrid ?? true) ? 'Włączone' : 'Wyłączone'
                  }`
                );
              }}
              title="Włącz/wyłącz przyciąganie do siatki 20px przy przesuwaniu i skalowaniu"
            >
              <Magnet style={{ width: '13px', height: '13px', color: '#34d399' }} />
              <span>Snap 20px</span>
            </button>
          </Show>

          <div class="bento-dock-divider" />

          {/* + Dodaj Panel Button */}
          <button
            class={`bento-dock-btn ${isAddPanelDrawerOpen() ? 'active' : ''}`}
            onClick={() => setIsAddPanelDrawerOpen(!isAddPanelDrawerOpen())}
            title="Włącz lub wyłącz kafelki w kokpicie"
          >
            <Plus style={{ width: '14px', height: '14px', color: '#38bdf8' }} />
            <span>+ Dodaj Panel</span>
          </button>

          {/* Przełącznik Tła Wizualnego */}
          <button
            class="bento-dock-btn"
            onClick={() => {
              const current = activePreset().backgroundMode;
              const nextMode =
                current === 'threejs' ? 'shader' :
                current === 'shader' ? 'graph' :
                current === 'graph' ? 'black' : 'threejs';
              setBackgroundMode(nextMode);
              toastStore.info(`Zmieniono tło: ${
                nextMode === 'threejs' ? '3D Three.js' :
                nextMode === 'shader' ? '2D Canvas Kinetic (lżejszy)' :
                nextMode === 'graph' ? 'Graf Wiedzy D3' : 'Minimalistyczny Black'
              }`);
            }}
            title="Przełącz tło: 3D Three.js ↔ 2D Canvas ↔ D3 Graf ↔ Minimalistyczny Black"
          >
            <span style={{ color: '#94a3b8' }}>Tło:</span>
            <span style={{ color: '#38bdf8', 'font-family': 'monospace' }}>
              {activePreset().backgroundMode === 'threejs' ? '3D WebGL' :
               activePreset().backgroundMode === 'shader' ? '2D Kinetic' :
               activePreset().backgroundMode === 'graph' ? 'D3 Graf' : 'Czarne'}
            </span>
          </button>

          <div class="bento-dock-divider" />

          {/* Dropdown Układów */}
          <select
            value={activePreset().id}
            onChange={(e) => switchPreset(e.currentTarget.value)}
            class="bento-select"
            title="Przełącz zapisany układ kokpitu"
          >
            <For each={presets()}>
              {(p) => <option value={p.id}>{p.name}</option>}
            </For>
          </select>

          {/* Przycisk Dostosuj Układ */}
          <button
            onClick={() => setIsCustomizerOpen(true)}
            class="bento-dock-btn"
            title="Dostosuj szczegółowo układ i zapisz własny preset"
          >
            <span>Dostosuj</span>
          </button>

          {/* Przycisk Reset */}
          <button
            onClick={() => {
              resetBentoToDefault();
              toastStore.success('Przywrócono fabryczny układ Bento');
            }}
            class="bento-control-btn"
            title="Zresetuj do fabrycznego układu Bento"
          >
            <RotateCcw style={{ width: '14px', height: '14px' }} />
          </button>
        </div>

        {/* ==================== DROPDOWN SZYBKIEGO DODAWANIA PANELI ==================== */}
        <Show when={isAddPanelDrawerOpen()}>
          <div class="bento-add-drawer">
            <div class="bento-add-drawer-header">
              <div class="bento-text-title">Dostępne Panele Kokpitu</div>
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <button
                  onClick={() => {
                    enableAllWidgets();
                    toastStore.success('Włączono wszystkie panele');
                  }}
                  class="bento-action-btn indigo"
                  style={{ padding: '3px 8px', 'font-size': '10px' }}
                >
                  Włącz Wszystkie
                </button>
                <button
                  onClick={() => setIsAddPanelDrawerOpen(false)}
                  class="bento-control-btn close"
                  title="Zamknij listę"
                >
                  <X style={{ width: '13px', height: '13px' }} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px', 'max-height': '360px', 'overflow-y': 'auto' }}>
              <For each={activePreset().widgets}>
                {(w) => (
                  <div
                    class="bento-add-item"
                    onClick={() => {
                      toggleWidget(w.id);
                      toastStore.info(`${w.enabled ? 'Ukryto' : 'Dodano'} panel "${w.title}"`);
                    }}
                  >
                    <div>
                      <div style={{ 'font-size': '12px', 'font-weight': '600', color: '#f8fafc' }}>
                        {w.title}
                      </div>
                      <div class="bento-text-muted">{w.subtitle}</div>
                    </div>
                    <button
                      class={`bento-add-btn ${w.enabled ? 'enabled' : 'disabled'}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleWidget(w.id);
                      }}
                    >
                      {w.enabled ? '✓ Włączony' : '+ Dodaj'}
                    </button>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>
      </header>

      {/* ==================== 3. GŁÓWNA PRZESTRZEŃ KOKPITU ==================== */}
      <Show when={activePreset().mode === 'cockpit'}>
        {/* Wariant A: Swobodna Canva (Freeform Absolute Drag & Resize) */}
        <Show
          when={isCanvasMode()}
          fallback={
            /* Wariant B: Siatka Bento (12-kolumnowy responsywny grid) */
            <main class="bento-main-viewport">
              <div class="bento-grid">
                <For each={sortedEnabledWidgets()}>
                  {(widget) => (
                    <BentoCardWrapper
                      widget={widget}
                      isCanvasMode={false}
                      snapToGrid={false}
                    >
                      {renderWidgetComponent(widget)}
                    </BentoCardWrapper>
                  )}
                </For>
              </div>
            </main>
          }
        >
          <main class="bento-canvas-viewport">
            <div class="bento-canvas-artboard">
              <For each={sortedEnabledWidgets()}>
                {(widget) => (
                  <BentoCardWrapper
                    widget={widget}
                    isCanvasMode={true}
                    snapToGrid={activePreset().snapToGrid ?? true}
                  >
                    {renderWidgetComponent(widget)}
                  </BentoCardWrapper>
                )}
              </For>
            </div>
          </main>
        </Show>
      </Show>

      {/* TRYB 2: PROJECTS DECK MODE (Przestronny widok projektów) */}
      <Show when={activePreset().mode === 'projects'}>
        <main class="bento-main-viewport">
          <div style={{ 'max-width': '1280px', margin: '0 auto', padding: '16px 0', display: 'flex', 'flex-direction': 'column', gap: '20px' }}>
            <div class="bento-flex-between">
              <div>
                <h2 style={{ 'font-size': '20px', 'font-weight': '700', color: '#ffffff', display: 'flex', 'align-items': 'center', gap: '8px', margin: 0 }}>
                  <FolderKanban style={{ width: '22px', height: '22px', color: '#818cf8' }} />
                  Projects Deck (Przestrzenie Robocze)
                </h2>
                <p class="bento-text-muted" style={{ 'margin-top': '4px' }}>
                  Wybierz projekt, aby wejść do tablicy Kanban, sprintów i dokumentacji .nvt.
                </p>
              </div>
              <button
                onClick={() => props.onNewProject()}
                class="bento-primary-btn"
              >
                <Plus style={{ width: '14px', height: '14px' }} />
                Stwórz Nowy Projekt
              </button>
            </div>

            <div style={{ display: 'grid', 'grid-template-columns': 'repeat(auto-fill, minmax(360px, 1fr))', gap: '18px' }}>
              <For each={projectList()}>
                {(proj, idx) => (
                  <div
                    class="bento-card"
                    style={{ padding: '20px', display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-between', gap: '14px' }}
                  >
                    <div class="bento-flex-between">
                      <div class="bento-flex-row" style={{ gap: '12px' }}>
                        <div
                          style={{
                            width: '44px',
                            height: '44px',
                            'border-radius': '12px',
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'center',
                            'font-family': 'monospace',
                            'font-weight': '700',
                            'font-size': '15px',
                            background: `${proj.color || '#6366f1'}20`,
                            border: `1px solid ${proj.color || '#6366f1'}45`,
                            color: proj.color || '#38bdf8',
                          }}
                        >
                          0{idx() + 1}
                        </div>
                        <div>
                          <h3 style={{ 'font-size': '15px', 'font-weight': '600', color: '#ffffff', margin: 0 }}>
                            {proj.name}
                          </h3>
                          <p class="bento-text-muted" style={{ margin: '2px 0 0 0' }}>
                            {proj.short_desc || 'Brak opisu projektu'}
                          </p>
                        </div>
                      </div>
                      <span class="bento-badge emerald">
                        {proj.has_sprints ? 'Sprinty Aktywne' : 'Kanban'}
                      </span>
                    </div>

                    <p style={{ 'font-size': '12px', color: '#cbd5e1', 'line-height': '1.5', margin: 0, 'min-height': '36px' }}>
                      {proj.short_desc
                        ? proj.short_desc
                        : 'Środowisko pracy zarządzane w standardzie NovumText oraz lokalnej bazy danych SQLite.'}
                    </p>

                    <div class="bento-flex-between" style={{ 'padding-top': '10px', 'border-top': '1px solid rgba(255, 255, 255, 0.06)' }}>
                      <div class="bento-flex-row" style={{ gap: '6px' }}>
                        <Show when={props.onEditProject}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onEditProject?.(proj);
                            }}
                            class="bento-control-btn"
                            title="Edytuj projekt"
                          >
                            <Edit style={{ width: '14px', height: '14px' }} />
                          </button>
                        </Show>
                        <button
                          onClick={(e) => handleDeleteProject(e, proj)}
                          class="bento-control-btn close"
                          title="Usuń projekt"
                        >
                          <Trash2 style={{ width: '14px', height: '14px' }} />
                        </button>
                      </div>

                      <button
                        onClick={() => props.onSelectProject?.(proj.id)}
                        class="bento-action-btn indigo"
                      >
                        <FolderOpen style={{ width: '13px', height: '13px' }} />
                        <span>Otwórz Workspace →</span>
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </main>
      </Show>

      {/* TRYB 3: ZEN FOCUS MODE (Czysty widok: rzeźba + zegar + skupienie) */}
      <Show when={activePreset().mode === 'zen'}>
        <main class="bento-main-viewport">
          <div style={{ 'max-width': '640px', margin: '40px auto', display: 'flex', 'flex-direction': 'column', 'align-items': 'center' }}>
            <ZenClockWidget colSpan={12} rowSpan={1} />
          </div>
        </main>
      </Show>

      {/* ==================== 4. DOLNY PASEK TELEMETRYCZNY ==================== */}
      <footer class="bento-status-bar">
        <div class="bento-flex-row" style={{ gap: '16px' }}>
          <span class="bento-flex-row" style={{ gap: '8px', color: '#f1f5f9' }}>
            <span class="pulse-dot" />
            Noven Quantum Cockpit • AST Engine
          </span>
          <span style={{ color: '#475569' }}>|</span>
          <span style={{ color: '#fbbf24' }}>
            Tryb: {isCanvasMode() ? 'Swobodna Canva' : 'Siatka Bento'} • {sortedEnabledWidgets().length} paneli
          </span>
        </div>
        <div class="bento-flex-row" style={{ gap: '16px' }}>
          <span style={{ color: '#38bdf8' }}>SQLite Connected (Zero-Cloud)</span>
          <span style={{ color: '#475569' }}>|</span>
          <span class="bento-flex-row" style={{ gap: '6px', color: '#34d399' }}>
            <Sparkles style={{ width: '12px', height: '12px' }} />
            60 FPS
          </span>
        </div>
      </footer>

      {/* Modal konfiguracji Bento */}
      <BentoCustomizerModal
        isOpen={isCustomizerOpen()}
        onClose={() => setIsCustomizerOpen(false)}
      />
    </div>
  );
};
