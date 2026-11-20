import { type Component, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { Gem, Plus, Columns3, ChevronUp, ChevronDown, X } from 'lucide-solid';
import type { Project } from '../../../types/kanban';

interface NoteItem {
  id: string;
  project_id: string;
  title: string;
  content: string;
  updated_at: string;
  folder?: string;
}

interface NotesCrystallizationWidgetProps {
  projects: Project[];
  colSpan?: number;
  rowSpan?: number;
  collapsed?: boolean;
  onOpenNote?: (projectId: string, noteId: string) => void;
  onNewNote?: () => void;
  onResize?: () => void;
  onToggleCollapse?: () => void;
  onClose?: () => void;
}

export const NotesCrystallizationWidget: Component<NotesCrystallizationWidgetProps> = (props) => {
  const [recentNotes] = createResource(async () => {
    try {
      const all = await invoke<NoteItem[]>('list_all_notes', { limit: 4 });
      return all;
    } catch (e) {
      console.error('Failed to load recent notes:', e);
      return [];
    }
  });

  const countWords = (text: string) => {
    if (!text) return 0;
    return text.trim().split(/\s+/).filter(Boolean).length;
  };

  return (
    <section
      class={`bento-card theme-cyan col-span-${props.colSpan || 4} row-span-${props.rowSpan || 1} ${
        props.collapsed ? 'collapsed' : ''
      }`}
    >
      {/* 1. Nagłówek Okna z Pełnymi Kontrolkami */}
      <header class="bento-card-header">
        <div class="bento-header-info">
          <div
            class="bento-header-icon"
            style={{
              background: 'rgba(56, 189, 248, 0.15)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#38bdf8',
            }}
          >
            <Gem style={{ width: '16px', height: '16px' }} />
          </div>
          <div class="bento-header-text">
            <div class="bento-header-title">
              <span>Krystalizacja (.nvt)</span>
              <span class="bento-badge cyan">AST SYNC</span>
            </div>
            <div class="bento-header-subtitle">Aktywne Dokumenty Wiedzy</div>
          </div>
        </div>

        {/* Kontrolki Zarządzania Oknem */}
        <div class="bento-card-controls">
          <button
            class="bento-control-btn"
            onClick={(e) => {
              e.stopPropagation();
              props.onNewNote?.();
            }}
            title="Nowa notatka .nvt"
          >
            <Plus style={{ width: '14px', height: '14px' }} />
          </button>
          <button
            class="bento-control-btn resize"
            onClick={(e) => {
              e.stopPropagation();
              props.onResize?.();
            }}
            title="Zmień szerokość (1/3 → 1/2 → Pełna)"
          >
            <Columns3 style={{ width: '13px', height: '13px' }} />
          </button>
          <button
            class="bento-control-btn collapse"
            onClick={(e) => {
              e.stopPropagation();
              props.onToggleCollapse?.();
            }}
            title={props.collapsed ? 'Rozwiń panel' : 'Zwiń panel'}
          >
            {props.collapsed ? (
              <ChevronDown style={{ width: '13px', height: '13px' }} />
            ) : (
              <ChevronUp style={{ width: '13px', height: '13px' }} />
            )}
          </button>
          <button
            class="bento-control-btn close"
            onClick={(e) => {
              e.stopPropagation();
              props.onClose?.();
            }}
            title="Ukryj panel"
          >
            <X style={{ width: '13px', height: '13px' }} />
          </button>
        </div>
      </header>

      {/* 2. Ciało Karty */}
      <div class="bento-card-body">
        <div style={{ display: 'flex', 'flex-direction': 'column', gap: '6px' }}>
          <Show
            when={(recentNotes() || []).length > 0}
            fallback={
              <div
                style={{
                  height: '80px',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'center',
                  color: '#64748b',
                  'font-family': 'monospace',
                  'font-size': '12px',
                  'text-align': 'center',
                }}
              >
                <span>Brak notatek w bazie. Stwórz pierwszą!</span>
              </div>
            }
          >
            <For each={recentNotes()}>
              {(note) => (
                <div
                  onClick={() => props.onOpenNote?.(note.project_id, note.id)}
                  class="bento-note-row"
                >
                  <div class="bento-flex-row" style={{ gap: '8px', 'min-width': '0' }}>
                    <span style={{ 'font-size': '14px' }}>💎</span>
                    <span
                      style={{
                        'font-size': '12px',
                        'font-family': 'monospace',
                        color: '#f1f5f9',
                        overflow: 'hidden',
                        'text-overflow': 'ellipsis',
                        'white-space': 'nowrap',
                      }}
                    >
                      {note.title.endsWith('.nvt') ? note.title : `${note.title}.nvt`}
                    </span>
                  </div>
                  <span
                    style={{
                      'font-size': '10px',
                      'font-family': 'monospace',
                      color: '#94a3b8',
                      'flex-shrink': '0',
                      'margin-left': '8px',
                    }}
                  >
                    {countWords(note.content)} słów • Live
                  </span>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>

      {/* 3. Stopka z Przyciskami */}
      <footer class="bento-card-footer">
        <span class="bento-flex-row" style={{ gap: '6px', color: '#34d399' }}>
          <span class="pulse-dot" />
          Live Parser OK
        </span>
        <button
          onClick={() => {
            const first = recentNotes()?.[0];
            if (first && props.onOpenNote) {
              props.onOpenNote(first.project_id, first.id);
            } else {
              props.onNewNote?.();
            }
          }}
          class="bento-action-btn cyan"
        >
          <span>Studio Notatek</span>
          <Gem style={{ width: '12px', height: '12px' }} />
        </button>
      </footer>
    </section>
  );
};
