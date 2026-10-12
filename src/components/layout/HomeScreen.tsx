import { type Component, createResource, createSignal, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Sparkles,
  Network,
  Search,
  Pencil,
  Trash2,
  BookOpen,
  Settings,
  Plus,
  FolderPlus,
  FolderOpen,
  ArrowRight,
  X,
} from 'lucide-solid';
import { GraphCanvas } from '../graph/GraphCanvas';
import { AntigravityCanvas } from './AntigravityCanvas';
import type { GraphData, GraphNodeDatum } from '../../types/graph';
import type { Project } from '../../types/kanban';
import { toastStore } from '../../services/toastStore';

interface HomeScreenProps {
  projects?: Project[];
  onNewProject: () => void;
  onSelectProject?: (projectId: string) => void;
  onEditProject?: (project: Project) => void;
  onProjectsChange?: () => void;
  onOpenSettings?: () => void;
  onOpenNvtGuide?: () => void;
}

export const HomeScreen: Component<HomeScreenProps> = (props) => {
  const [backgroundMode, setBackgroundMode] = createSignal<'shader' | 'graph'>('shader');
  const [searchQuery, setSearchQuery] = createSignal('');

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

  const hasNodes = () => (globalGraph()?.nodes || []).length > 0;
  const projectList = () => props.projects || [];

  const filteredProjects = () => {
    const q = searchQuery().trim().toLowerCase();
    if (!q) return projectList();
    return projectList().filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.short_desc && p.short_desc.toLowerCase().includes(q))
    );
  };

  const handleDeleteProjectQuick = async (e: MouseEvent, proj: Project) => {
    e.stopPropagation();
    const confirmed = window.prompt(
      `Aby trwale usunąć projekt "${proj.name}" wraz ze wszystkimi zadaniami i notatkami, wpisz jego dokładną nazwę:`,
      ''
    );
    if (confirmed !== proj.name) {
      if (confirmed !== null) {
        toastStore.info('Anulowano: wpisana nazwa nie zgadza się');
      }
      return;
    }
    try {
      await invoke('delete_project', { id: proj.id });
      toastStore.success(`Projekt "${proj.name}" został pomyślnie usunięty`);
      if (props.onProjectsChange) {
        props.onProjectsChange();
      }
    } catch (err) {
      toastStore.error(`Błąd usuwania projektu: ${err}`);
    }
  };

  return (
    <div
      class="home-screen-wrapper"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#0d0d12',
      }}
    >
      {/* 1. TŁO: WebGL Antigravity Shader lub Globalny Graf Powiązań */}
      <Show
        when={backgroundMode() === 'graph' && hasNodes()}
        fallback={<AntigravityCanvas opacity={0.65} />}
      >
        <div style={{ position: 'absolute', inset: 0, opacity: 0.6, 'z-index': 1 }}>
          <GraphCanvas
            nodes={globalGraph()!.nodes}
            edges={globalGraph()!.edges}
            chargeStrength={-280}
            linkDistance={90}
            searchQuery=""
            onNodeClick={handleNodeClick}
          />
        </div>
      </Show>

      {/* 2. Przełącznik trybu tła (Prawy górny róg) */}
      <div
        style={{
          position: 'absolute',
          top: '16px',
          right: '24px',
          'z-index': 10,
          display: 'flex',
          gap: '8px',
          background: 'rgba(26, 26, 36, 0.75)',
          'backdrop-filter': 'blur(12px)',
          border: '1px solid rgba(144, 143, 160, 0.25)',
          padding: '4px',
          'border-radius': '20px',
        }}
      >
        <button
          style={{
            padding: '4px 12px',
            'border-radius': '16px',
            'font-size': '11px',
            'font-weight': '600',
            background: backgroundMode() === 'shader' ? '#6366f1' : 'transparent',
            color: backgroundMode() === 'shader' ? '#ffffff' : '#908fa0',
            transition: 'all 0.2s',
          }}
          onClick={() => setBackgroundMode('shader')}
        >
          <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
            <Sparkles size={12} />
            <span>Kosmos Antigravity</span>
          </span>
        </button>
        <button
          style={{
            padding: '4px 12px',
            'border-radius': '16px',
            'font-size': '11px',
            'font-weight': '600',
            background: backgroundMode() === 'graph' ? '#6366f1' : 'transparent',
            color: backgroundMode() === 'graph' ? '#ffffff' : '#908fa0',
            transition: 'all 0.2s',
          }}
          onClick={() => setBackgroundMode('graph')}
        >
          <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
            <Network size={12} />
            <span>Graf Wiedzy</span>
          </span>
        </button>
      </div>

      {/* 3. Lewitujące elementy geometryczne 3D (Antigravity Floating Nodes) */}
      <div style={{ position: 'absolute', inset: 0, 'pointer-events': 'none', 'z-index': 2, overflow: 'hidden' }}>
        {/* Orbital SVG Circles */}
        <svg
          class="animate-orbit"
          style={{
            position: 'absolute',
            top: '-80px',
            left: '-80px',
            width: '580px',
            height: '580px',
            color: 'rgba(99, 102, 241, 0.12)',
          }}
          fill="none"
          viewBox="0 0 100 100"
        >
          <circle cx="50" cy="50" r="48" stroke="currentColor" stroke-dasharray="1 3" stroke-width="0.4" />
          <circle cx="50" cy="50" r="36" stroke="currentColor" stroke-dasharray="3 4" stroke-width="0.3" />
          <ellipse cx="50" cy="50" rx="46" ry="18" stroke="currentColor" stroke-dasharray="2 5" stroke-width="0.3" transform="rotate(28 50 50)" />
        </svg>

        {/* Floating Glass Cube Top-Left */}
        <div class="animate-float" style={{ position: 'absolute', top: '12%', left: '8%' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              'border-radius': '14px',
              background: 'rgba(31, 31, 45, 0.45)',
              border: '1px solid rgba(192, 193, 255, 0.35)',
              'backdrop-filter': 'blur(10px)',
              transform: 'rotate(15deg)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'center',
              'box-shadow': '0 8px 32px rgba(99, 102, 241, 0.2)',
            }}
          >
            <div
              style={{
                width: '24px',
                height: '24px',
                border: '1px solid rgba(192, 193, 255, 0.7)',
                transform: 'rotate(45deg)',
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'center',
              }}
            >
              <span style={{ width: '6px', height: '6px', background: '#c0c1ff', 'border-radius': '50%' }} />
            </div>
          </div>
        </div>

        {/* Floating Glass Orb Bottom-Right */}
        <div class="animate-float-slow" style={{ position: 'absolute', bottom: '10%', right: '7%' }}>
          <div
            style={{
              width: '68px',
              height: '68px',
              'border-radius': '50%',
              background: 'rgba(31, 31, 45, 0.35)',
              border: '1px solid rgba(255, 183, 131, 0.35)',
              'backdrop-filter': 'blur(8px)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'center',
              'box-shadow': '0 8px 32px rgba(217, 119, 33, 0.15)',
            }}
          >
            <span style={{ 'font-family': 'monospace', 'font-size': '10px', color: '#ffb783' }}>AST//2.0</span>
          </div>
        </div>
      </div>

      {/* 4. GŁÓWNY PANEL LAUNCHERA (Antigravity Command Deck) */}
      <div
        class="home-screen"
        style={{
          position: 'relative',
          'z-index': 5,
          height: '100%',
          'overflow-y': 'auto',
          padding: 'clamp(8px, 1.8vh, 20px) clamp(12px, 2vw, 20px)',
          display: 'flex',
          'flex-direction': 'column',
          'align-items': 'center',
          'box-sizing': 'border-box',
        }}
      >
        <div
          class="antigravity-glass-panel"
          style={{
            position: 'relative',
            margin: 'auto 0',
            padding: 'clamp(14px, 2vh, 26px) clamp(16px, 2.5vw, 36px)',
            'border-radius': '20px',
            display: 'flex',
            'flex-direction': 'column',
            'align-items': 'center',
            'max-width': '840px',
            width: '100%',
            'box-sizing': 'border-box',
          }}
        >
          {/* Glowing neon top strip */}
          <div
            class="antigravity-neon-strip"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: '2px',
              'border-top-left-radius': '20px',
              'border-top-right-radius': '20px',
            }}
          />

          {/* Logo & Header */}
          <div style={{ display: 'flex', 'align-items': 'center', gap: '14px', 'margin-bottom': '12px' }}>
            <div
              style={{
                width: '46px',
                height: '46px',
                'border-radius': '12px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'center',
                'font-size': '22px',
                'font-weight': '900',
                color: '#ffffff',
                'box-shadow': '0 0 20px rgba(99, 102, 241, 0.45)',
              }}
            >
              Nv
            </div>
            <div>
              <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                <span style={{ 'font-size': '24px', 'font-weight': '800', 'letter-spacing': '-0.02em', color: '#ffffff' }}>
                  Noven
                </span>
                <span
                  style={{
                    'font-size': '10px',
                    'font-family': 'monospace',
                    background: 'rgba(99, 102, 241, 0.2)',
                    color: '#c0c1ff',
                    border: '1px solid rgba(99, 102, 241, 0.4)',
                    padding: '2px 8px',
                    'border-radius': '10px',
                    'font-weight': '700',
                  }}
                >
                  ANTIGRAVITY EDITION
                </span>
              </div>
              <div style={{ 'font-size': '12px', color: '#908fa0' }}>
                Centrum dowodzenia projektami & aktywne dokumenty NovumText (.nvt)
              </div>
            </div>
          </div>

          {/* Wyszukiwarka Przestrzeni Roboczych */}
          <Show when={projectList().length > 0}>
            <div style={{ width: '100%', 'margin-top': 'clamp(6px, 1vh, 14px)', 'margin-bottom': 'clamp(8px, 1.2vh, 14px)', 'flex-shrink': 0 }}>
              <div
                style={{
                  display: 'flex',
                  'align-items': 'center',
                  background: 'rgba(12, 12, 18, 0.75)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  'border-radius': '12px',
                  padding: '9px 14px',
                  gap: '10px',
                  'box-shadow': 'inset 0 1px 2px rgba(0, 0, 0, 0.3)',
                }}
              >
                <Search size={15} color="#818cf8" />
                <input
                  type="text"
                  placeholder="Wyszukaj przestrzeń roboczą... (Filtruj w locie)"
                  value={searchQuery()}
                  onInput={(e) => setSearchQuery(e.currentTarget.value)}
                  style={{
                    flex: 1,
                    background: 'transparent',
                    border: 'none',
                    color: '#f1f5f9',
                    'font-size': '13px',
                    outline: 'none',
                  }}
                />
                <Show when={searchQuery()}>
                  <button
                    type="button"
                    style={{
                      background: 'rgba(255, 255, 255, 0.1)',
                      border: 'none',
                      color: '#94a3b8',
                      'border-radius': '50%',
                      width: '18px',
                      height: '18px',
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'center',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    onClick={() => setSearchQuery('')}
                    title="Wyczyść filtr"
                  >
                    <X size={11} />
                  </button>
                </Show>
                <span class="home-kbd">Ctrl+K</span>
              </div>
            </div>
          </Show>

          {/* Siatka Kart Projektów */}
          <Show
            when={filteredProjects().length > 0}
            fallback={
              <div
                style={{
                  width: '100%',
                  padding: 'clamp(20px, 3vh, 32px) 16px',
                  display: 'flex',
                  'flex-direction': 'column',
                  'align-items': 'center',
                  'justify-content': 'center',
                  background: 'rgba(24, 24, 34, 0.65)',
                  border: '1px dashed rgba(144, 143, 160, 0.35)',
                  'border-radius': '16px',
                  'margin-top': '8px',
                  'margin-bottom': 'clamp(12px, 1.8vh, 20px)',
                  'text-align': 'center',
                  'flex-shrink': 0,
                }}
              >
                <FolderPlus size={40} color="#818cf8" style={{ 'margin-bottom': '10px', opacity: 0.9 }} />
                <div style={{ 'font-size': '15px', 'font-weight': '700', color: '#ffffff', 'margin-bottom': '6px' }}>
                  {searchQuery() ? 'Brak wyników wyszukiwania' : 'Brak utworzonych projektów'}
                </div>
                <div style={{ 'font-size': '12px', color: '#908fa0', 'max-width': '420px', 'margin-bottom': '18px', 'line-height': '1.5' }}>
                  {searchQuery()
                    ? `Nie znaleziono projektów pasujących do "${searchQuery()}". Wyczyść filtr lub utwórz nowy projekt.`
                    : 'Noven to Twoje centrum projektów, zadań Kanban i notatek NovumText (.nvt). Utwórz swój pierwszy projekt, aby rozpocząć.'}
                </div>
                <button
                  onClick={props.onNewProject}
                  class="home-action-btn home-action-btn-primary"
                >
                  <Plus size={15} />
                  <span>Utwórz Nowy Projekt</span>
                </button>
              </div>
            }
          >
            <div style={{ width: '100%', 'margin-bottom': 'clamp(10px, 1.8vh, 18px)', 'flex-shrink': 1, 'min-height': 0 }}>
              <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-bottom': 'clamp(6px, 1vh, 10px)' }}>
                <span style={{ 'font-size': '11px', 'font-weight': '700', color: '#94a3b8', 'text-transform': 'uppercase', 'letter-spacing': '0.06em' }}>
                  Twoje Przestrzenie ({filteredProjects().length})
                </span>
                <button
                  onClick={props.onNewProject}
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '6px',
                    padding: '5px 12px',
                    'border-radius': '8px',
                    background: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)',
                    color: '#ffffff',
                    'font-size': '12px',
                    'font-weight': '600',
                    'white-space': 'nowrap',
                    'flex-shrink': 0,
                    border: '1px solid rgba(192, 193, 255, 0.3)',
                    cursor: 'pointer',
                    'box-shadow': '0 2px 10px rgba(99, 102, 241, 0.35)',
                    transition: 'all 0.2s',
                  }}
                  title="Utwórz nowy projekt (Ctrl+N)"
                >
                  <Plus size={14} />
                  <span>Nowy Projekt</span>
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  'grid-template-columns': 'repeat(auto-fill, minmax(230px, 1fr))',
                  gap: '12px',
                  'max-height': 'clamp(140px, 32vh, 260px)',
                  'overflow-y': 'auto',
                  padding: '4px 4px 8px 4px',
                }}
              >
                <For each={filteredProjects()}>
                  {(proj) => {
                    const bg = proj.cover_image || 'linear-gradient(135deg, #1e1b4b 0%, #312e81 60%, #4338ca 100%)';
                    const isGrad = bg.startsWith('linear-gradient') || bg.startsWith('radial-gradient');
                    return (
                      <div
                        class="project-card-modern"
                        onClick={() => props.onSelectProject && props.onSelectProject(proj.id)}
                      >
                        {/* Okładka Projektu */}
                        <div
                          style={{
                            height: '84px',
                            background: isGrad ? bg : `url("${bg}") center/cover no-repeat`,
                            position: 'relative',
                            display: 'flex',
                            'align-items': 'flex-end',
                            padding: '10px 12px',
                          }}
                        >
                          <div
                            style={{
                              position: 'absolute',
                              inset: 0,
                              background: 'linear-gradient(to top, rgba(14, 14, 20, 0.95) 0%, rgba(14, 14, 20, 0.4) 60%, rgba(14, 14, 20, 0.15) 100%)',
                            }}
                          />
                          <div style={{ position: 'relative', 'z-index': 2, display: 'flex', 'align-items': 'center', gap: '6px' }}>
                            <span
                              style={{
                                'font-size': '10px',
                                'font-family': 'monospace',
                                color: '#c7d2fe',
                                background: 'rgba(30, 27, 75, 0.8)',
                                padding: '2px 7px',
                                'border-radius': '6px',
                                border: '1px solid rgba(129, 140, 248, 0.35)',
                                'font-weight': '700',
                              }}
                            >
                              PROJEKT
                            </span>

                            <Show when={proj.project_dir}>
                              <span
                                style={{
                                  'font-size': '10px',
                                  'font-family': 'monospace',
                                  color: '#a7f3d0',
                                  background: 'rgba(6, 78, 59, 0.85)',
                                  padding: '2px 7px',
                                  'border-radius': '6px',
                                  border: '1px solid rgba(52, 211, 153, 0.4)',
                                  'font-weight': '600',
                                  display: 'inline-flex',
                                  'align-items': 'center',
                                  gap: '4px',
                                }}
                                title={`Folder: ${proj.project_dir}`}
                              >
                                <FolderOpen size={11} color="#34d399" />
                                VAULT
                              </span>
                            </Show>
                          </div>

                          {/* Quick Actions (Edit & Delete) */}
                          <div
                            class="card-actions-quick"
                            style={{
                              position: 'absolute',
                              top: '8px',
                              right: '8px',
                              'z-index': 3,
                              display: 'flex',
                              gap: '5px',
                            }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Show when={props.onEditProject}>
                              <button
                                type="button"
                                style={{
                                  background: 'rgba(15, 15, 23, 0.85)',
                                  color: '#e2e8f0',
                                  border: '1px solid rgba(255, 255, 255, 0.18)',
                                  'border-radius': '7px',
                                  padding: '5px 8px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  'align-items': 'center',
                                  'backdrop-filter': 'blur(6px)',
                                }}
                                onClick={() => props.onEditProject!(proj)}
                                title="Edytuj projekt (nazwa, okładka, opis, katalog, usunięcie)"
                              >
                                <Pencil size={12} />
                              </button>
                            </Show>

                            <button
                              type="button"
                              style={{
                                background: 'rgba(15, 15, 23, 0.85)',
                                color: '#f87171',
                                border: '1px solid rgba(248, 113, 113, 0.35)',
                                'border-radius': '7px',
                                padding: '5px 8px',
                                cursor: 'pointer',
                                display: 'flex',
                                'align-items': 'center',
                                'backdrop-filter': 'blur(6px)',
                              }}
                              onClick={(e) => handleDeleteProjectQuick(e, proj)}
                              title="Usuń projekt"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* Dane projektu */}
                        <div style={{ padding: '12px 14px', flex: 1, display: 'flex', 'flex-direction': 'column', 'justify-content': 'space-between' }}>
                          <div>
                            <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
                              <span
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  'border-radius': '50%',
                                  background: proj.color || '#6366f1',
                                  'box-shadow': `0 0 8px ${proj.color || '#6366f1'}88`,
                                  'flex-shrink': 0,
                                }}
                              />
                              <div
                                style={{
                                  'font-weight': '700',
                                  'font-size': '14px',
                                  color: '#f8fafc',
                                  overflow: 'hidden',
                                  'text-overflow': 'ellipsis',
                                  'white-space': 'nowrap',
                                }}
                              >
                                {proj.name}
                              </div>
                            </div>
                            <div
                              style={{
                                'font-size': '11px',
                                color: '#94a3b8',
                                'margin-top': '4px',
                                overflow: 'hidden',
                                'text-overflow': 'ellipsis',
                                'white-space': 'nowrap',
                              }}
                            >
                              {proj.short_desc || 'Brak dodatkowego opisu'}
                            </div>
                          </div>

                          <div
                            style={{
                              'margin-top': '10px',
                              'padding-top': '8px',
                              'border-top': '1px solid rgba(255, 255, 255, 0.08)',
                              display: 'flex',
                              'justify-content': 'space-between',
                              'align-items': 'center',
                            }}
                          >
                            <span
                              class="open-arrow"
                              style={{
                                'font-size': '11px',
                                color: '#818cf8',
                                'font-weight': '600',
                                display: 'inline-flex',
                                'align-items': 'center',
                                gap: '4px',
                              }}
                            >
                              <span>Otwórz przestrzeń</span>
                              <ArrowRight size={12} />
                            </span>
                            <span
                              style={{
                                'font-size': '10px',
                                'font-family': 'monospace',
                                color: '#64748b',
                              }}
                            >
                              #{proj.id.slice(0, 4)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                </For>
              </div>
            </div>
          </Show>

          {/* Przyciski Akcji Głównych */}
          <div
            style={{
              display: 'flex',
              gap: '12px',
              'align-items': 'center',
              'flex-wrap': 'wrap',
              'justify-content': 'center',
              'flex-shrink': 0,
              'margin-top': 'clamp(8px, 1.4vh, 14px)',
              'margin-bottom': 'clamp(6px, 1.2vh, 12px)',
            }}
          >
            <button
              onClick={props.onNewProject}
              class="home-action-btn home-action-btn-primary"
            >
              <Plus size={16} />
              <span>Nowy Projekt</span>
            </button>

            <Show when={props.onOpenNvtGuide}>
              <button
                onClick={props.onOpenNvtGuide}
                class="home-action-btn home-action-btn-secondary"
              >
                <BookOpen size={16} color="#818cf8" />
                <span>Przewodnik NVT & Playground</span>
              </button>
            </Show>

            <Show when={props.onOpenSettings}>
              <button
                onClick={props.onOpenSettings}
                class="home-action-btn home-action-btn-secondary"
              >
                <Settings size={16} color="#94a3b8" />
                <span>Ustawienia Noven & AI</span>
              </button>
            </Show>
          </div>

          {/* Skróty Klawiszowe HUD */}
          <div
            style={{
              'margin-top': 'clamp(4px, 1vh, 10px)',
              width: '100%',
              display: 'flex',
              'justify-content': 'center',
              gap: '16px',
              'flex-wrap': 'wrap',
              'font-size': '11px',
              color: '#94a3b8',
              'flex-shrink': 0,
            }}
          >
            <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
              <span class="home-kbd">Ctrl+K</span> Paleta poleceń
            </span>
            <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
              <span class="home-kbd">Ctrl+Shift+N</span> Szybki Atom
            </span>
            <span
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '5px',
                cursor: props.onOpenSettings ? 'pointer' : 'default',
              }}
              onClick={props.onOpenSettings}
            >
              <span class="home-kbd">Ctrl+,</span> Ustawienia Systemu
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
