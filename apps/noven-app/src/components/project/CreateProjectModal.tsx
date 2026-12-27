import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import { toastStore } from '../../services/toastStore';
import { Portal } from 'solid-js/web';
import { invoke } from '@tauri-apps/api/core';
import { FolderPlus, FolderOpen, X } from 'lucide-solid';
import '../../styles/modal.css';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const COVER_PRESETS = [
  { label: 'Indygo Cyberpunk', value: 'linear-gradient(135deg, #1e1b4b 0%, #4338ca 100%)' },
  { label: 'Bursztynowy Zachód', value: 'linear-gradient(135deg, #451a03 0%, #d97706 100%)' },
  { label: 'Szmaragdowa Zorza', value: 'linear-gradient(135deg, #064e3b 0%, #059669 100%)' },
  { label: 'Głęboki Ocean', value: 'linear-gradient(135deg, #083344 0%, #0284c7 100%)' },
  { label: 'Fioletowy Neon', value: 'linear-gradient(135deg, #3b0764 0%, #9333ea 100%)' },
  { label: 'Karmazynowy Zmierzch', value: 'linear-gradient(135deg, #4c0519 0%, #e11d48 100%)' },
  { label: 'Grafitowy Mrok', value: 'linear-gradient(135deg, #0f172a 0%, #334155 100%)' },
];

export const CreateProjectModal: Component<CreateProjectModalProps> = (props) => {
  const [name, setName] = createSignal('');
  const [desc, setDesc] = createSignal('');
  const [projectDir, setProjectDir] = createSignal('');
  const [coverImage, setCoverImage] = createSignal(COVER_PRESETS[0].value);
  const [customUrl, setCustomUrl] = createSignal('');
  const [activeTab, setActiveTab] = createSignal<'presets' | 'custom'>('presets');
  const [isSubmitting, setIsSubmitting] = createSignal(false);
  const [isPickingDir, setIsPickingDir] = createSignal(false);

  createEffect(() => {
    if (!props.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown));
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

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!name().trim() || isSubmitting()) return;

    setIsSubmitting(true);
    try {
      const normalizedDir = projectDir().trim() || null;
      const created = await invoke<any>('create_project', {
        name: name().trim(),
        shortDesc: desc().trim(),
        coverImage: coverImage() || null,
        projectDir: normalizedDir,
      });

      if (normalizedDir && created?.id) {
        try {
          await invoke('export_project_vault', {
            projectId: created.id,
            vaultDir: normalizedDir,
          });
        } catch (syncErr) {
          console.warn('Vault initial export failed:', syncErr);
        }
      }

      setName('');
      setDesc('');
      setProjectDir('');
      setCoverImage(COVER_PRESETS[0].value);
      props.onSuccess();
      props.onClose();
    } catch (err) {
      console.error('Failed to create project:', err);
      toastStore.error('Błąd podczas tworzenia projektu');
    } finally {
      setIsSubmitting(false);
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
    <Show when={props.isOpen}>
      <Portal>
        <div class="modal-overlay" onClick={props.onClose}>
          <div class="modal-content" style="max-width: 560px; max-height: 88vh; display: flex; flex-direction: column; overflow: hidden;" onClick={(e) => e.stopPropagation()}>
            <div class="modal-header" style="flex-shrink: 0;">
              <h3 class="modal-title" style="display: flex; align-items: center; gap: 8px;">
                <FolderPlus size={18} color="var(--accent, #6366f1)" />
                <span>Nowy Projekt</span>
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
                        {name() || 'Tytuł Nowego Projektu'}
                      </div>
                      <div style={{ 'font-size': '12px', color: '#cbd5e1' }}>
                        {desc() || 'Krótki opis lub tagi...'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Wybór Okładki: Presety vs Własny URL / Plik */}
                <div style="display: flex; gap: 8px; border-bottom: 1px solid var(--border); padding-bottom: 8px;">
                  <button
                    type="button"
                    class={`btn btn-secondary ${activeTab() === 'presets' ? 'btn-primary' : ''}`}
                    style="font-size: 11px; padding: 4px 10px;"
                    onClick={() => setActiveTab('presets')}
                  >
                    🎨 Gotowe Motywy
                  </button>
                  <button
                    type="button"
                    class={`btn btn-secondary ${activeTab() === 'custom' ? 'btn-primary' : ''}`}
                    style="font-size: 11px; padding: 4px 10px;"
                    onClick={() => setActiveTab('custom')}
                  >
                    🔗 Własny Obrazek / Plik
                  </button>
                </div>

                <Show
                  when={activeTab() === 'presets'}
                  fallback={
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                      <input
                        type="text"
                        class="form-control"
                        placeholder="https://images.unsplash.com/... lub URL grafiki"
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
                          📁 Wybierz plik z dysku
                          <input
                            type="file"
                            accept="image/*"
                            style="display: none;"
                            onChange={handleFileUpload}
                          />
                        </label>
                        <span style="font-size: 11px; color: var(--text-muted);">
                          Obsługuje PNG, JPG, WebP, SVG
                        </span>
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
                    placeholder="Np. E-commerce v2, Nowa Gra, Aplikacja Mobilna"
                    required
                    autofocus
                  />
                </div>

                <div class="form-group" style="margin: 0;">
                  <label>Krótki opis</label>
                  <textarea
                    class="form-control"
                    rows={2}
                    value={desc()}
                    onInput={(e) => setDesc(e.currentTarget.value)}
                    placeholder="Główne cele, technologie, lub opis przestrzeni..."
                  />
                </div>

                <div class="form-group" style="margin: 0;">
                  <label style="display: flex; justify-content: space-between; align-items: center;">
                    <span style="display: inline-flex; align-items: center; gap: 6px;"><FolderOpen size={13} /> Katalog Projektu (Vault / Git / Noven IDE)</span>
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
                    Pozwala <strong>Noven IDE</strong> otwierać folder projektu bezpośrednio, a także umożliwia wersjonowanie w Git, diffy w GitHub Desktop oraz synchronizację Vault (pliki <code>.nvt</code> i <code>.json</code>).
                  </div>
                </div>
              </div>

              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onClick={props.onClose}>
                  Anuluj
                </button>
                <button type="submit" class="btn btn-primary" disabled={isSubmitting() || !name().trim()}>
                  {isSubmitting() ? 'Tworzenie...' : 'Utwórz projekt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </Portal>
    </Show>
  );
};
