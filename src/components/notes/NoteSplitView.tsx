import { type Component, createSignal, createEffect, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';

export const NoteSplitView: Component<{ noteId: string, onSave: () => void }> = (props) => {
  const [content, setContent] = createSignal('');
  const [title, setTitle] = createSignal('');
  const [html, setHtml] = createSignal('');
  const [loading, setLoading] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [successMsg, setSuccessMsg] = createSignal(false);

  // Załadowanie notatki przy zmianie ID
  createEffect(() => {
    const id = props.noteId;
    if (!id) return;
    setLoading(true);
    setSuccessMsg(false);
    invoke('get_note', { noteId: id }).then((note: any) => {
      setTitle(note.title);
      setContent(note.content);
      setLoading(false);
    }).catch(e => {
      console.error(e);
      setLoading(false);
    });
  });

  // Renderowanie NVT (Debounced)
  createEffect(() => {
    const text = content();
    if (loading()) return;
    const timer = setTimeout(() => {
      invoke<string>('parse_nvt_content', { content: text })
        .then(res => setHtml(res))
        .catch(err => console.error(err));
    }, 300);
    return () => clearTimeout(timer);
  });

  const handleSave = async () => {
    setSaving(true);
    setSuccessMsg(false);
    try {
      await invoke('update_note', {
        noteId: props.noteId,
        title: title(),
        content: content(),
      });
      props.onSave();
      setSuccessMsg(true);
      setTimeout(() => setSuccessMsg(false), 2000);
    } catch (e) {
      console.error('Failed to save note', e);
    }
    setSaving(false);
  };

  return (
    <div style="display: flex; flex-direction: column; height: 100%;">
      {/* Pasek narzędzi / Tytuł */}
      <div style="padding: 16px; border-bottom: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between; background-color: var(--surface-color);">
        <input 
          type="text" 
          value={title()} 
          onInput={(e) => setTitle(e.target.value)} 
          style="font-size: 20px; font-weight: 600; background: transparent; border: none; outline: none; color: var(--text-primary); width: 60%; font-family: 'Inter', sans-serif;"
          placeholder="Tytuł notatki"
          disabled={loading()}
        />
        <div style="display: flex; align-items: center; gap: 12px;">
          <Show when={successMsg()}>
            <span style="color: #10b981; font-size: 14px; font-weight: 500;">Zapisano!</span>
          </Show>
          <button class="btn btn-primary" style="border-radius: var(--radius-md);" onClick={handleSave} disabled={saving() || loading()}>
            {saving() ? 'Zapisywanie...' : 'Zapisz (Ctrl+S)'}
          </button>
        </div>
      </div>

      {/* Edytor i Podgląd */}
      <div style="display: flex; height: 100%; overflow: hidden;">
        {/* Lewa strona - Edytor (Surowy NVT) */}
        <div style="flex: 1; border-right: 1px solid var(--border-color); padding: 16px; display: flex; flex-direction: column;">
          <Show when={!loading()} fallback={<div style="color: var(--text-secondary);">Ładowanie notatki...</div>}>
            <textarea
              class="nvt-editor"
              value={content()}
              onInput={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder="Zacznij pisać tutaj. Możesz używać # nagłówków, *{pogrubień}, +[ ] zadań..."
              style="flex: 1; width: 100%; background: transparent; border: none; resize: none; color: var(--text-primary); font-family: 'Fira Code', monospace; font-size: 14px; line-height: 1.6; outline: none;"
            />
          </Show>
        </div>

        {/* Prawa strona - Podgląd NVT HTML */}
        <div class="nvt-preview" style="flex: 1; padding: 24px; overflow-y: auto; background-color: var(--bg-color);">
          <div innerHTML={html()} style="max-width: 800px; margin: 0 auto;" />
        </div>
      </div>
    </div>
  );
};
