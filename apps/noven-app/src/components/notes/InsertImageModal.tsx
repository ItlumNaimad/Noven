import { type Component, createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  Image as ImageIcon,
  Upload,
  Link,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Check,
  X,
  Loader2,
} from 'lucide-solid';
import { toastStore } from '../../services/toastStore';
import '../../styles/modal.css';

interface InsertImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (snippet: string) => void;
  projectId?: string;
}

const SCALE_PRESETS = ['25', '50', '75', '100', '125', '150'];
const RADIUS_PRESETS = ['0px', '8px', '16px', '50%'];

export const InsertImageModal: Component<InsertImageModalProps> = (props) => {
  const [sourceType, setSourceType] = createSignal<'url' | 'file'>('url');
  const [imageUrl, setImageUrl] = createSignal('https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800');
  const [altText, setAltText] = createSignal('Podgląd architektury');
  const [caption, setCaption] = createSignal('');
  const [width, setWidth] = createSignal('520px');
  const [height, setHeight] = createSignal('auto');
  const [scale, setScale] = createSignal('100');
  const [align, setAlign] = createSignal<'center' | 'left' | 'right'>('center');
  const [marginPreset, setMarginPreset] = createSignal('20px auto');
  const [borderRadius, setBorderRadius] = createSignal('10px');
  const [shadow, setShadow] = createSignal(true);
  const [border, setBorder] = createSignal('rgba(255,255,255,0.12)');
  const [isDraggingFile, setIsDraggingFile] = createSignal(false);
  const [isUploading, setIsUploading] = createSignal(false);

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

  const processImageFile = (file: File) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(file.name)) {
      toastStore.warning(`Plik "${file.name}" nie jest rozpoznawanym obrazem`);
      return;
    }

    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = async (loadEvent) => {
      const result = loadEvent.target?.result as string;
      try {
        if (!result) return;
        if (props.projectId) {
          try {
            const res: any = await invoke('save_project_image', {
              projectId: props.projectId,
              folder: 'images',
              fileName: file.name,
              base64Data: result,
              createNote: false,
            });
            const resolvedUrl = res.asset_url || res.relative_path;
            if (!resolvedUrl) {
              throw new Error('Brak ścieżki zwróconej przez backend');
            }
            setImageUrl(resolvedUrl);
            toastStore.success(`Zapisano obraz "${file.name}" w zasobach projektu`);
          } catch (err) {
            console.warn('Could not save image to project assets:', err);
            toastStore.warning(
              `Nie udało się zapisać pliku w zasobach projektu (${err}). Użyj adresu URL lub spróbuj ponownie.`
            );
            return;
          }
        } else {
          toastStore.warning('Brak aktywnego projektu — nie można zapisać pliku w zasobach projektu.');
          return;
        }

        if (!altText() || altText() === 'Podgląd architektury') {
          setAltText(file.name.replace(/\.[^/.]+$/, ''));
        }
      } finally {
        setIsUploading(false);
      }
    };
    reader.onerror = () => {
      setIsUploading(false);
      toastStore.error('Nie udało się odczytać pliku graficznego');
    };
    reader.readAsDataURL(file);
  };

  const handleFileUpload = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      processImageFile(input.files[0]);
      input.value = '';
    }
  };

  const handleDropZoneDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);
    const files = e.dataTransfer?.files;
    if (files && files[0]) {
      setSourceType('file');
      processImageFile(files[0]);
    }
  };

  const handleModalPaste = (e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        e.preventDefault();
        const file = items[i].getAsFile();
        if (file) {
          setSourceType('file');
          processImageFile(file);
        }
        return;
      }
    }
  };

  const generateSnippet = () => {
    const parts: string[] = [];

    parts.push(`src="${imageUrl()}"`);

    if (width() && width() !== 'auto') {
      parts.push(`width=${width()}`);
    }
    if (height() && height() !== 'auto') {
      parts.push(`height=${height()}`);
    }
    if (scale() && scale() !== '100') {
      const scaleNum = (parseFloat(scale()) / 100).toFixed(2);
      parts.push(`scale=${scaleNum}`);
    }

    if (marginPreset()) {
      parts.push(`margin="${marginPreset()}"`);
    }

    if (align() !== 'center') {
      parts.push(`align="${align()}"`);
    } else {
      parts.push(`align="center"`);
    }

    if (borderRadius() && borderRadius() !== '0px') {
      parts.push(`radius=${borderRadius()}`);
    }
    if (shadow()) {
      parts.push(`shadow=true`);
    }
    if (border() && border() !== 'none') {
      parts.push(`border="${border()}"`);
    }

    if (altText().trim()) {
      parts.push(`alt="${altText().trim()}"`);
    }
    if (caption().trim()) {
      parts.push(`caption="${caption().trim()}"`);
    }

    return `\nimage{${parts.join(', ')}}\n`;
  };

  const handleEditInPhoto = async () => {
    const raw = imageUrl().trim();
    const isLocalPath = raw.length > 0 && !/^(https?:|data:|blob:|asset:|tauri:)/i.test(raw);
    try {
      await invoke<string>('launch_noven_photo', {
        filePath: isLocalPath ? raw : null,
        projectId: props.projectId ?? null,
        newSize: null,
      });
      toastStore.info('Uruchamianie Noven Photo...');
    } catch (err) {
      toastStore.error(`Nie udało się uruchomić Noven Photo: ${err}`);
    }
  };

  const handleInsert = () => {
    props.onInsert(generateSnippet());
    props.onClose();
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div
          class="modal-content"
          style={{ width: 'min(620px, 95vw)', display: 'flex', 'flex-direction': 'column', 'max-height': '90vh', overflow: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
          onPaste={handleModalPaste}
        >
          {/* Nagłówek modala */}
          <div class="modal-header">
            <h3 class="modal-title" style="display: flex; align-items: center; gap: 8px;">
              <ImageIcon size={18} style={{ color: 'var(--accent)' }} />
              <span>Wstawianie Obrazka NVT</span>
            </h3>
            <button type="button" class="modal-close-btn" onClick={props.onClose} aria-label="Zamknij" title="Zamknij (Esc)">
              <X size={16} />
            </button>
          </div>

          {/* Formularz ze scrollowalnym ciałem */}
          <div class="modal-body" style="padding: 20px;">
            {/* 1. Źródło grafiki: URL vs Plik */}
            <div class="form-group">
              <label class="form-label">Źródło Grafiki</label>
              <div style="display: flex; gap: 8px; margin-bottom: 4px;">
                <button
                  type="button"
                  class={`btn btn-sm ${sourceType() === 'url' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setSourceType('url')}
                >
                  <Link size={13} />
                  <span>Adres URL / Ścieżka</span>
                </button>
                <button
                  type="button"
                  class={`btn btn-sm ${sourceType() === 'file' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setSourceType('file')}
                >
                  <Upload size={13} />
                  <span>Plik z dysku / Upuść / Ctrl+V</span>
                </button>
              </div>

              <Show
                when={sourceType() === 'url'}
                fallback={
                  <div style="display: flex; flex-direction: column; gap: 8px;">
                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsDraggingFile(true);
                      }}
                      onDragLeave={(e) => {
                        e.stopPropagation();
                        setIsDraggingFile(false);
                      }}
                      onDrop={handleDropZoneDrop}
                      style={{
                        display: 'flex',
                        'flex-direction': 'column',
                        'align-items': 'center',
                        'justify-content': 'center',
                        gap: '6px',
                        padding: '16px',
                        'border-radius': 'var(--radius-md)',
                        border: isDraggingFile() ? '2px dashed var(--accent)' : '1px dashed var(--border)',
                        background: isDraggingFile() ? 'var(--accent-subtle)' : 'var(--surface-input)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        transition: 'all var(--transition-fast)',
                        'text-align': 'center',
                      }}
                    >
                      <Show
                        when={!isUploading()}
                        fallback={
                          <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px', color: 'var(--accent)', 'font-size': '12px', 'font-weight': 600 }}>
                            <Loader2 size={15} class="spin" /> Zapisywanie grafiki w zasobach projektu...
                          </span>
                        }
                      >
                        <Upload size={18} style={{ color: 'var(--accent)' }} />
                        <span style={{ 'font-size': '12.5px', 'font-weight': 600, color: 'var(--text-primary)' }}>
                          Kliknij, aby wybrać plik, upuść tutaj lub wklej (Ctrl+V)
                        </span>
                        <span style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                          Plik zostanie zapisany w katalogu zasobów projektu (assets/images) i osadzony przez lokalną ścieżkę.
                        </span>
                      </Show>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                  </div>
                }
              >
                <input
                  type="text"
                  class="form-input"
                  placeholder="https://... URL grafiki lub lokalna ścieżka zasobu"
                  value={imageUrl()}
                  onInput={(e) => setImageUrl(e.currentTarget.value)}
                />
              </Show>
            </div>

            {/* 2. Podgląd na żywo grafiki */}
            <div class="form-group">
              <label class="form-label">Podgląd Na Żywo</label>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={handleDropZoneDrop}
                style={{
                  background: 'var(--surface-input)',
                  border: isDraggingFile() ? '2px dashed var(--accent)' : '1px solid var(--border)',
                  'border-radius': 'var(--radius-md)',
                  padding: '16px',
                  display: 'flex',
                  'flex-direction': 'column',
                  'align-items': align() === 'center' ? 'center' : align() === 'left' ? 'flex-start' : 'flex-end',
                  'justify-content': 'center',
                  'min-height': '140px',
                  'max-height': '220px',
                  overflow: 'hidden',
                }}
              >
                <Show
                  when={imageUrl()}
                  fallback={<span style="color: var(--text-muted); font-size: 12px;">Brak wybranego obrazka</span>}
                >
                  <img
                    src={imageUrl()}
                    alt={altText()}
                    style={{
                      'max-width': `${scale()}%`,
                      'max-height': '160px',
                      'border-radius': borderRadius(),
                      border: border() !== 'none' ? `1px solid ${border()}` : 'none',
                      'box-shadow': shadow() ? 'var(--shadow-lg)' : 'none',
                      'object-fit': 'contain',
                      transition: 'all 0.2s ease',
                    }}
                  />
                  <Show when={caption()}>
                    <span style="font-size: 11px; color: var(--text-muted); margin-top: 6px; font-style: italic;">
                      {caption()}
                    </span>
                  </Show>
                </Show>
              </div>
            </div>

            {/* 3. Wymiary i Skalowanie */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Szerokość (width)</label>
                <div style="display: flex; gap: 6px;">
                  <input
                    type="text"
                    class="form-input"
                    value={width()}
                    onInput={(e) => setWidth(e.currentTarget.value)}
                    placeholder="np. 480px, 80%, auto"
                    style="flex: 1;"
                  />
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    onClick={() => setWidth('100%')}
                    title="100% szerokości"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    onClick={() => setWidth('480px')}
                    title="480px"
                  >
                    480
                  </button>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">Wysokość (height)</label>
                <div style="display: flex; gap: 6px;">
                  <input
                    type="text"
                    class="form-input"
                    value={height()}
                    onInput={(e) => setHeight(e.currentTarget.value)}
                    placeholder="auto, 240px, 320px"
                    style="flex: 1;"
                  />
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    onClick={() => setHeight('auto')}
                  >
                    auto
                  </button>
                </div>
              </div>
            </div>

            <div class="form-group">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <label class="form-label" style={{ margin: 0 }}>
                  Skalowanie (scale: {scale()}%)
                </label>
                <div style="display: flex; gap: 4px;">
                  <For each={SCALE_PRESETS}>
                    {(preset) => (
                      <button
                        type="button"
                        class={`btn btn-sm ${scale() === preset ? 'btn-primary' : 'btn-secondary'}`}
                        style="padding: 2px 7px; font-size: 10.5px;"
                        onClick={() => setScale(preset)}
                      >
                        {preset}%
                      </button>
                    )}
                  </For>
                </div>
              </div>
              <input
                type="range"
                min="25"
                max="150"
                step="5"
                value={scale()}
                onInput={(e) => setScale(e.currentTarget.value)}
                style="width: 100%; accent-color: var(--accent); margin-top: 4px;"
              />
            </div>

            {/* 4. Marginesy & Wyrównanie */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Wyrównanie (align)</label>
                <div style="display: flex; gap: 6px;">
                  <button
                    type="button"
                    class={`btn btn-sm ${align() === 'left' ? 'btn-primary' : 'btn-secondary'}`}
                    style="flex: 1;"
                    onClick={() => { setAlign('left'); setMarginPreset('16px 0'); }}
                  >
                    <AlignLeft size={13} />
                    <span>Lewo</span>
                  </button>
                  <button
                    type="button"
                    class={`btn btn-sm ${align() === 'center' ? 'btn-primary' : 'btn-secondary'}`}
                    style="flex: 1;"
                    onClick={() => { setAlign('center'); setMarginPreset('20px auto'); }}
                  >
                    <AlignCenter size={13} />
                    <span>Środek</span>
                  </button>
                  <button
                    type="button"
                    class={`btn btn-sm ${align() === 'right' ? 'btn-primary' : 'btn-secondary'}`}
                    style="flex: 1;"
                    onClick={() => { setAlign('right'); setMarginPreset('16px 0'); }}
                  >
                    <AlignRight size={13} />
                    <span>Prawo</span>
                  </button>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">Margines (margin)</label>
                <input
                  type="text"
                  class="form-input"
                  value={marginPreset()}
                  onInput={(e) => setMarginPreset(e.currentTarget.value)}
                  placeholder="np. 20px auto, 16px 0, 0"
                />
              </div>
            </div>

            {/* 5. Zaokrąglenie i Efekty */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Zaokrąglenie rogów (radius)</label>
                <div style="display: flex; gap: 6px;">
                  <For each={RADIUS_PRESETS}>
                    {(r) => (
                      <button
                        type="button"
                        class={`btn btn-sm ${borderRadius() === r ? 'btn-primary' : 'btn-secondary'}`}
                        style="flex: 1;"
                        onClick={() => setBorderRadius(r)}
                      >
                        {r === '50%' ? 'Koło' : r}
                      </button>
                    )}
                  </For>
                </div>
              </div>

              <div class="form-group">
                <label class="form-label">Cień i Obramowanie</label>
                <div style="display: flex; gap: 10px; align-items: center;">
                  <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); cursor: pointer; white-space: nowrap;">
                    <input
                      type="checkbox"
                      checked={shadow()}
                      onChange={(e) => setShadow(e.currentTarget.checked)}
                      style="accent-color: var(--accent);"
                    />
                    <span>Cień</span>
                  </label>
                  <select
                    class="form-select form-select-sm"
                    value={border()}
                    onChange={(e) => setBorder(e.currentTarget.value)}
                    style="flex: 1;"
                  >
                    <option value="none">Brak ramki</option>
                    <option value="rgba(255,255,255,0.12)">Subtelna ramka</option>
                    <option value="#6366f1">Akcent Fioletowy</option>
                    <option value="#38bdf8">Akcent Błękitny</option>
                  </select>
                </div>
              </div>
            </div>

            {/* 6. Podpis i Alt */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div class="form-group">
                <label class="form-label">Tekst alternatywny (alt)</label>
                <input
                  type="text"
                  class="form-input"
                  value={altText()}
                  onInput={(e) => setAltText(e.currentTarget.value)}
                  placeholder="Krótki opis grafiki"
                />
              </div>

              <div class="form-group">
                <label class="form-label">Podpis pod grafiką (caption)</label>
                <input
                  type="text"
                  class="form-input"
                  value={caption()}
                  onInput={(e) => setCaption(e.currentTarget.value)}
                  placeholder="Opcjonalny podpis"
                />
              </div>
            </div>

            {/* 7. Wygenerowany kod snippetu NVT */}
            <div class="form-group">
              <label class="form-label">Generowany Kod NVT</label>
              <pre
                style="background: var(--surface-input); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 10px; font-family: var(--font-mono); font-size: 11.5px; color: var(--accent); overflow-x: auto; margin: 0; white-space: pre-wrap; word-break: break-all;"
              >
                {generateSnippet().trim()}
              </pre>
            </div>
          </div>

          {/* Stopka modala */}
          <div class="modal-footer">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              style={{ 'margin-right': 'auto' }}
              onClick={() => void handleEditInPhoto()}
              title="Uruchom edytor graficzny Noven Photo"
            >
              <ImageIcon size={13} />
              <span>Edytuj w Noven Photo</span>
            </button>
            <button type="button" class="btn btn-secondary" onClick={props.onClose}>
              Anuluj
            </button>
            <button
              type="button"
              class="btn btn-primary"
              onClick={handleInsert}
              disabled={!imageUrl().trim() || isUploading()}
            >
              <Check size={14} />
              <span>Wstaw Obrazek do NVT</span>
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};
