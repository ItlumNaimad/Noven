import { type Component, createSignal, createResource, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { NoteSplitView } from './NoteSplitView';

interface Note {
  id: string;
  project_id: string;
  title: string;
  content: string;
  content_hash: string;
  created_at: string;
  updated_at: string;
}

export const NotesDashboard: Component<{ projectId: string }> = (props) => {
  const [activeNoteId, setActiveNoteId] = createSignal<string | null>(null);

  const fetchNotes = async (projectId: string) => {
    return await invoke<Note[]>('list_notes', { projectId });
  };

  const [notes, { mutate, refetch }] = createResource(() => props.projectId, fetchNotes);

  const handleCreateNote = async () => {
    try {
      const newNote = await invoke<Note>('create_note', {
        projectId: props.projectId,
        title: 'Nowa Notatka',
        content: '# Nowa Notatka\n\n'
      });
      mutate((prev) => [newNote, ...(prev || [])]);
      setActiveNoteId(newNote.id);
    } catch (e) {
      console.error('Failed to create note', e);
    }
  };

  return (
    <div style="display: flex; height: 100%; width: 100%; border-radius: var(--radius-lg); overflow: hidden; background-color: var(--surface-color);">
      <div style="width: 250px; border-right: 1px solid var(--border-color); display: flex; flex-direction: column; background-color: var(--surface-color);">
        <div style="padding: 16px; border-bottom: 1px solid var(--border-color);">
          <button class="btn btn-primary" style="width: 100%; border-radius: var(--radius-md);" onClick={handleCreateNote}>
            + Nowa Notatka
          </button>
        </div>
        <div style="flex: 1; overflow-y: auto;">
          <Show when={notes.loading}>
            <div style="padding: 16px; color: var(--text-secondary); text-align: center;">Ładowanie...</div>
          </Show>
          <For each={notes()}>
            {(note) => (
              <div 
                style={{
                  padding: '12px 16px',
                  cursor: 'pointer',
                  "background-color": activeNoteId() === note.id ? 'var(--hover-color)' : 'transparent',
                  "border-left": activeNoteId() === note.id ? '3px solid var(--primary-color)' : '3px solid transparent',
                  transition: 'background-color 0.2s ease'
                }}
                onClick={() => setActiveNoteId(note.id)}
              >
                <div style="font-weight: 500; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; color: var(--text-primary);">
                  {note.title}
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); margin-top: 4px;">
                  {new Date(note.updated_at).toLocaleDateString()}
                </div>
              </div>
            )}
          </For>
        </div>
      </div>
      <div style="flex: 1; height: 100%; background-color: var(--bg-color);">
        <Show 
          when={activeNoteId()} 
          fallback={<div style="display: flex; align-items: center; justify-content: center; height: 100%; color: var(--text-secondary);">Wybierz notatkę z listy lub utwórz nową by rozpocząć edycję</div>}
        >
          <NoteSplitView noteId={activeNoteId()!} onSave={() => refetch()} />
        </Show>
      </div>
    </div>
  );
};
