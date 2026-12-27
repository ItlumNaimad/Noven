import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { invoke } from '@tauri-apps/api/core';
import { Settings, FolderOpen, Palette, Image as ImageIcon, Trash2, X } from 'lucide-solid';
import type { Project } from '../../types/kanban';
import { COVER_PRESETS } from './CreateProjectModal';
import { toastStore } from '../../services/toastStore';
import { confirmAction } from '../../stores/confirmStore';
import '../../styles/modal.css';

interface EditProjectModalProps {
  isOpen: boolean;
  project: Project | null;
  onClose: () => void;
  onSuccess: () => void;
}

export const EditProjectModal: Component<EditProjectModalProps> = (props) => {
  const [name, setName] = createSignal('');
  const [desc, setDesc] = createSignal('');
  const [projectDir, setProjectDir] = createSignal('');
  const [color, setColor] = createSignal('#6366f1');
  const [coverImage, setCoverImage] = createSignal(COVER_PRESETS[0].value);
  const [customUrl, setCustomUrl] = createSignal('');
  const [activeTab, setActiveTab] = createSignal<'presets' | 'custom'>('presets');
  const [isDeleting, setIsDeleting] = createSignal(false);
  const [isSaving, setIsSaving] = createSignal(false);
  const [isPickingDir, setIsPickingDir] = createSignal(false);

  createEffect(() => {
    if (!props.isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        props.onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    onCleanup(() => window.removeEventListener('keydown', handleEsc));
  });

  createEffect(() => {
    const p = props.project;
    if (p) {
      setName(p.name);
      setDesc(p.short_desc || '');
      setProjectDir(p.project_dir || '');
      setColor(p.color || '#6366f1');
      setCoverImage(p.cover_image || COVER_PRESETS[0].value);
      setCustomUrl(p.cover_image || '');
    } else {
      setName('');
      setDesc('');
      setProjectDir('');
      setColor('#6366f1');
      setCoverImage(COVER_PRESETS[0].value);
      setCustomUrl('');
    }
  });

  const handleFileUpload = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = (loadEvent) => {
        const result = loadEvent.target?.result as string;
        if (result) {
          setCoverImage(result);
          setActiveTab('custom');
          setCustomUrl(result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePickDirectory = async () => {
    if (isPickingDir()) return;
    setIsPickingDir(true);
    try {
      const selected = await invoke<string | null>('pick_directory');
      if (selected) {
        setProjectDir(selected);
      }
    } catch (err) {
      console.error('Błąd wyboru folderu:', err);
      toastStore.error('Nie udało się otworzyć wyboru folderu.');
    } finally {
      setIsPickingDir(false);
    }
  };

  const handleDelete = async () => {
    if (!props.project || isDeleting()) return;
    const projName = props.project.name;
    const ok = await confirmAction({
      title: `Usuń projekt "${projName}"`,
      message: `UWAGA: Czy na pewno chcesz trwale usunąć projekt "${projName}" wraz ze wszystkimi zadaniami, kolumnami, notatkami i sprintami? Tej operacji nie można cofnąć.`,
      confirmLabel: 'Usuń projekt trwale',
      variant: 'danger',
    });
    if (!ok) return;

    setIsDeleting(true);
    try {
      await invoke('delete_project', { id: props.project.id });
      toastStore.success(`Projekt "${projName}" został trwale usunięty.`);
      props.onSuccess();
      props.onClose();
    } catch (err) {
      console.error('Błąd usuwania projektu:', err);
      toastStore.error(`Błąd usuwania projektu: ${err}`);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!props.project || !name().trim() || isSaving()) return;

    setIsSaving(true);
    try {
      const normalizedDir = projectDir().trim() || null;
      await invoke('update_project', {
        id: props.project.id,
        name: name().trim(),
        shortDesc: desc().trim(),
        color: color(),
        coverImage: coverImage() || null,
        projectDir: normalizedDir,
      });

      if (normalizedDir) {
        try {
          await invoke('export_project_vault', {
            projectId: props.project.id,
            vaultDir: normalizedDir,
          });
        } catch (syncErr) {
          console.warn('Vault export error:', syncErr);
        }
      }

      toastStore.success(`Zaktualizowano projekt "${name().trim()}"`);
      props.onSuccess();
      props.onClose();
    } catch (err) {
      console.error('Failed to update project:', err);
      toastStore.error(`Błąd podczas zapisywania projektu: ${err}`);
    } finally {
      setIsSaving(false);
    }
  };

  const getBackgroundStyle = () => {
    const c = coverImage();
    if (!c) return { background: COVER_PRESETS[0].value };
    if (c.startsWith('linear-gradient') || c.startsWith('radial-gradient')) {
      return { background: c };
    }
    return {
      'background-image': `url("${c}")`,
      'background-size': 'cover',
      'background-position': 'center',
    };
  };

  return (
    <Show when={props.isOpen && props.project}>
      <Portal>
        <div class="modal-overlay" onClick={props.onClose}>
          <div class="modal-content" style="max-width: 540px; display: flex; flex-direction: column; max-height: 90vh; overflow: hidden;" onClick={(e) => e.stopPropagation()}>
            <div class="modal-header">
              <h3 class="modal-title" style="display: flex; align-items: center; gap: 8px;">
                <Settings size={18} class="text-accent" />
                <span>Edycja Projektu</span>
              </h3>
              <button class="modal-close-btn" onClick={props.onClose} aria-label="Zamknij"><X size={16} /></button>
            </div>
            <form onSubmit={handleSubmit} style="display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden;">
              <div class="modal-body" style="display: flex; flex-direction: column; gap: 14px; overflow-y: auto; flex: 1; min-height: 0; padding: 18px 24px;">
                {/* Podgląd Okładki Projektu */}
                <div>
                  <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 6px; display: block;">
                    Okładka Projektu
                  </label>
                  <div
                    style={{
                      height: '110px',
                      'border-radius': '10px',
                      overflow: 'hidden',
                      position: 'relative',
                      display: 'flex',
                      'align-items': 'flex-end',
                      padding: '14px',
                      border: '1px solid var(--border)',
                      ...getBackgroundStyle(),
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'linear-gradient(to top, rgba(15, 23, 42, 0.85) 0%, transparent 60%)',
                      }}
                    />
                    <div style={{ position: 'relative', 'z-index': 1 }}>
                      <div style={{ 'font-size': '16px', 'font-weight': '700', color: '#ffffff' }}>
                        {name() || 'Tytuł Projektu'}
                      </div>
                      <div style={{ 'font-size': '12px', color: '#cbd5e1' }}>
                        {desc() || 'Krótki opis lub tagi...'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Wybór Okładki */}
                <div style="display: flex; gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 8px;">
                  <button
                    type="button"
                    class={`btn btn-secondary ${activeTab() === 'presets' ? 'btn-primary' : ''}`}
                    style="font-size: 11px; padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px;"
                    onClick={() => setActiveTab('presets')}
                  >
                    <Palette size={13} />
                    <span>Gotowe Motywy</span>
                  </button>
                  <button
                    type="button"
                    class={`btn btn-secondary ${activeTab() === 'custom' ? 'btn-primary' : ''}`}
                    style="font-size: 11px; padding: 6px 12px; display: inline-flex; align-items: center; gap: 6px;"
                    onClick={() => setActiveTab('custom')}
                  >
                    <ImageIcon size={13} />
                    <span>Własny Obrazek / Plik</span>
                  </button>
                </div>

                <Show
                  when={activeTab() === 'presets'}
                  fallback={
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                      <input
                        type="text"
                        class="form-control"
                        placeholder="https://... URL grafiki lub data:image"
                        value={customUrl()}
                        onInput={(e) => {
                          setCustomUrl(e.currentTarget.value);
                          setCoverImage(e.currentTarget.value);
                        }}
                      />
                      <div style="display: flex; align-items: center; gap: 8px;">
                        <label
                          class="btn btn-secondary"
                          style="font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;"
                        >
                          📁 Zmień plik z dysku
                          <input
                            type="file"
                            accept="image/*"
                            style="display: none;"
                            onChange={handleFileUpload}
                          />
                        </label>
                      </div>
                    </div>
                  }
                >
                  <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
                    <For each={COVER_PRESETS}>
                      {(preset) => (
                        <div
                          style={{
                            height: '42px',
                            'border-radius': '6px',
                            background: preset.value,
                            cursor: 'pointer',
                            border: coverImage() === preset.value ? '2px solid #ffffff' : '1px solid var(--border)',
                            'box-shadow': coverImage() === preset.value ? '0 0 0 2px var(--accent)' : 'none',
                            display: 'flex',
                            'align-items': 'center',
                            'justify-content': 'center',
                            'font-size': '10px',
                            'font-weight': '600',
                            color: '#ffffff',
                            'text-shadow': '0 1px 2px rgba(0,0,0,0.6)',
                            transition: 'all 0.15s ease',
                          }}
                          onClick={() => setCoverImage(preset.value)}
                          title={preset.label}
                        >
                          {coverImage() === preset.value ? '✓' : ''}
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                <div class="form-group" style="margin: 0;">
                  <label>Nazwa projektu *</label>
                  <input
                    class="form-control"
                    type="text"
                    value={name()}
                    onInput={(e) => setName(e.currentTarget.value)}
                    required
                  />
                </div>

                <div class="form-group" style="margin: 0;">
                  <label>Krótki opis</label>
                  <textarea
                    class="form-control"
                    rows={2}
                    value={desc()}
                    onInput={(e) => setDesc(e.currentTarget.value)}
                  />
                </div>

                <div class="form-group" style="margin: 0;">
                  <label style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="display: flex; align-items: center; gap: 6px;">
                      <FolderOpen size={14} class="text-accent" />
                      <span>Katalog Projektu (Vault / Git / Noven IDE)</span>
                    </span>
                    <span style="font-size: 10px; color: var(--accent); font-weight: normal;">Opcjonalne</span>
                  </label>
                  <div style="display: flex; gap: 8px;">
                    <input
                      class="form-control"
                      type="text"
                      value={projectDir()}
                      onInput={(e) => setProjectDir(e.currentTarget.value)}
                      placeholder="Np. C:\Users\TwojUser\Projekty\MojProjekt lub repo Git"
                      style="flex: 1;"
                    />
                    <Show when={projectDir().trim()}>
                      <button
                        type="button"
                        class="btn btn-secondary"
                        style="white-space: nowrap; padding: 6px 10px; font-size: 12px; display: inline-flex; align-items: center; gap: 4px;"
                        onClick={() => setProjectDir('')}
                        aria-label="Wyczyść katalog projektu"
                        title="Odłącz katalog projektu"
                      >
                        <X size={13} />
                        <span>Wyczyść</span>
                      </button>
                    </Show>
                    <button
                      type="button"
                      class="btn btn-secondary"
                      style="white-space: nowrap; padding: 6px 12px; font-size: 12px;"
                      onClick={handlePickDirectory}
                      disabled={isPickingDir()}
                    >
                      {isPickingDir() ? 'Wybieranie...' : 'Przeglądaj...'}
                    </button>
                  </div>
                  <div style="font-size: 10.5px; color: var(--text-muted); margin-top: 4px; line-height: 1.35;">
                    Pozwala <strong>Noven IDE</strong> otwierać folder projektu bezpośrednio, a także umożliwia wersjonowanie w Git, podgląd w GitHub Desktop oraz synchronizację Vault (pliki <code>.nvt</code> i <code>.json</code>).
                  </div>
                </div>
              </div>

              <div class="modal-footer" style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                <button
                  type="button"
                  class="btn"
                  style="display: inline-flex; align-items: center; gap: 6px; background: rgba(239, 68, 68, 0.15); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.35); padding: 7px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.2s;"
                  onClick={handleDelete}
                  disabled={isDeleting()}
                >
                  <Trash2 size={14} />
                  <span>{isDeleting() ? 'Usuwanie...' : 'Usuń projekt'}</span>
                </button>
                <div style="display: flex; gap: 8px;">
                  <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                    Anuluj
                  </button>
                  <button type="submit" class="btn btn-primary" disabled={isSaving()}>
                    {isSaving() ? 'Zapisywanie...' : 'Zapisz zmiany'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      </Portal>
    </Show>
  );
};
