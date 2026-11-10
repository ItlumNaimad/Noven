import { type Component, createSignal, Show } from 'solid-js';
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
} from 'lucide-solid';
import '../../styles/modal.css';

interface InsertImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (snippet: string) => void;
  projectId?: string;
}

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

  const handleFileUpload = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      const file = input.files[0];
      const reader = new FileReader();
      reader.onload = async (loadEvent) => {
        const result = loadEvent.target?.result as string;
        if (result) {
          if (props.projectId) {
            try {
              const res: any = await invoke('save_project_image', {
                projectId: props.projectId,
                folder: 'images',
                fileName: file.name,
                base64Data: result,
                createNote: false,
              });
              setImageUrl(res.asset_url || res.relative_path);
            } catch (err) {
              console.warn('Could not save to project assets, using base64 fallback:', err);
              setImageUrl(result);
            }
          } else {
            setImageUrl(result);
          }
          if (!altText() || altText() === 'Podgląd architektury') {
            setAltText(file.name.replace(/\.[^/.]+$/, ''));
          }
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const generateSnippet = () => {
    const parts: string[] = [];

    // 1. Źródło obrazka
    parts.push(`src="${imageUrl()}"`);

    // 2. Skalowanie i wymiary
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

    // 3. Marginesy
    if (marginPreset()) {
      parts.push(`margin="${marginPreset()}"`);
    }

    // 4. Wyrównanie
    if (align() !== 'center') {
      parts.push(`align="${align()}"`);
    } else {
      parts.push(`align="center"`);
    }

    // 5. Stylistyka: zaokrąglenie, cień, ramka
    if (borderRadius() && borderRadius() !== '0px') {
      parts.push(`radius=${borderRadius()}`);
    }
    if (shadow()) {
      parts.push(`shadow=true`);
    }
    if (border() && border() !== 'none') {
      parts.push(`border="${border()}"`);
    }

    // 6. Podpis & Alt
    if (altText().trim()) {
      parts.push(`alt="${altText().trim()}"`);
    }
    if (caption().trim()) {
      parts.push(`caption="${caption().trim()}"`);
    }

    return `\nimage{${parts.join(', ')}}\n`;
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
          style={{ 'max-width': '620px', display: 'flex', 'flex-direction': 'column', 'max-height': '90vh', overflow: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Nagłówek modala */}
          <div class="modal-header">
            <h3 class="modal-title" style="display: flex; align-items: center; gap: 8px;">
              <ImageIcon size={18} class="text-accent" />
              <span>Wstawianie Obrazka NVT</span>
            </h3>
            <button class="modal-close-btn" onClick={props.onClose} aria-label="Zamknij"><X size={16} /></button>
          </div>

          {/* Formularz ze scrollowalnym ciałem */}
          <div class="modal-body" style="display: flex; flex-direction: column; gap: 16px; overflow-y: auto; flex: 1; min-height: 0; padding: 20px;">
            {/* 1. Źródło grafiki: URL vs Plik */}
            <div>
              <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 6px; display: block;">
                Źródło Grafiki
              </label>
              <div style="display: flex; gap: 8px; margin-bottom: 8px;">
                <button
                  type="button"
                  class={`btn btn-secondary ${sourceType() === 'url' ? 'btn-primary' : ''}`}
                  style="font-size: 11px; padding: 5px 12px; display: inline-flex; align-items: center; gap: 6px;"
                  onClick={() => setSourceType('url')}
                >
                  <Link size={13} />
                  <span>Adres URL / Sieć</span>
                </button>
                <button
                  type="button"
                  class={`btn btn-secondary ${sourceType() === 'file' ? 'btn-primary' : ''}`}
                  style="font-size: 11px; padding: 5px 12px; display: inline-flex; align-items: center; gap: 6px;"
                  onClick={() => setSourceType('file')}
                >
                  <Upload size={13} />
                  <span>Wybierz Plik z Dysku</span>
                </button>
              </div>

              <Show
                when={sourceType() === 'url'}
                fallback={
                  <div style="display: flex; flex-direction: column; gap: 6px;">
                    <input
                      type="file"
                      accept="image/*"
                      class="form-control"
                      onChange={handleFileUpload}
                      style="font-size: 12px;"
                    />
                    <span style="font-size: 10.5px; color: var(--text-muted);">
                      Wybrany plik zostanie osadzony bezpośrednio w dokumencie jako lokalny data-url.
                    </span>
                  </div>
                }
              >
                <input
                  type="text"
                  class="form-control"
                  placeholder="https://... URL grafiki lub lokalna ścieżka"
                  value={imageUrl()}
                  onInput={(e) => setImageUrl(e.currentTarget.value)}
                />
              </Show>
            </div>

            {/* 2. Podgląd na żywo grafiki */}
            <div>
              <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 6px; display: block;">
                Podgląd Na Żywo
              </label>
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.65)',
                  border: '1px solid var(--border)',
                  'border-radius': '8px',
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
                      'box-shadow': shadow() ? '0 10px 25px -5px rgba(0,0,0,0.5), 0 0 15px rgba(99,102,241,0.2)' : 'none',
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
              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Szerokość (width)
                </label>
                <div style="display: flex; gap: 6px;">
                  <input
                    type="text"
                    class="form-control"
                    value={width()}
                    onInput={(e) => setWidth(e.currentTarget.value)}
                    placeholder="np. 480px, 80%, auto"
                    style="flex: 1;"
                  />
                  <button
                    type="button"
                    class="btn btn-secondary"
                    style="padding: 4px 8px; font-size: 11px;"
                    onClick={() => setWidth('100%')}
                    title="100% szerokości"
                  >
                    100%
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    style="padding: 4px 8px; font-size: 11px;"
                    onClick={() => setWidth('480px')}
                    title="480px"
                  >
                    480
                  </button>
                </div>
              </div>

              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Wysokość (height)
                </label>
                <div style="display: flex; gap: 6px;">
                  <input
                    type="text"
                    class="form-control"
                    value={height()}
                    onInput={(e) => setHeight(e.currentTarget.value)}
                    placeholder="auto, 240px, 320px"
                    style="flex: 1;"
                  />
                  <button
                    type="button"
                    class="btn btn-secondary"
                    style="padding: 4px 8px; font-size: 11px;"
                    onClick={() => setHeight('auto')}
                  >
                    auto
                  </button>
                </div>
              </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr; gap: 12px;">
              <div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                  <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">
                    Skalowanie (scale: {scale()}%)
                  </label>
                  <div style="display: flex; gap: 4px;">
                    {['25', '50', '75', '100', '125', '150'].map((preset) => (
                      <button
                        type="button"
                        class={`btn btn-secondary ${scale() === preset ? 'btn-primary' : ''}`}
                        style="padding: 2px 6px; font-size: 10px; border-radius: 4px;"
                        onClick={() => setScale(preset)}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  min="25"
                  max="150"
                  step="5"
                  value={scale()}
                  onInput={(e) => setScale(e.currentTarget.value)}
                  style="width: 100%; accent-color: var(--accent); margin-top: 6px;"
                />
              </div>
            </div>

            {/* 4. Marginesy & Wyrównanie */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Wyrównanie (align)
                </label>
                <div style="display: flex; gap: 6px;">
                  <button
                    type="button"
                    class={`btn btn-secondary ${align() === 'left' ? 'btn-primary' : ''}`}
                    style="flex: 1; padding: 6px; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;"
                    onClick={() => { setAlign('left'); setMarginPreset('16px 0'); }}
                  >
                    <AlignLeft size={13} />
                    <span>Lewo</span>
                  </button>
                  <button
                    type="button"
                    class={`btn btn-secondary ${align() === 'center' ? 'btn-primary' : ''}`}
                    style="flex: 1; padding: 6px; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;"
                    onClick={() => { setAlign('center'); setMarginPreset('20px auto'); }}
                  >
                    <AlignCenter size={13} />
                    <span>Środek</span>
                  </button>
                  <button
                    type="button"
                    class={`btn btn-secondary ${align() === 'right' ? 'btn-primary' : ''}`}
                    style="flex: 1; padding: 6px; font-size: 11px; display: inline-flex; align-items: center; justify-content: center; gap: 4px;"
                    onClick={() => { setAlign('right'); setMarginPreset('16px 0'); }}
                  >
                    <AlignRight size={13} />
                    <span>Prawo</span>
                  </button>
                </div>
              </div>

              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Margines (margin)
                </label>
                <input
                  type="text"
                  class="form-control"
                  value={marginPreset()}
                  onInput={(e) => setMarginPreset(e.currentTarget.value)}
                  placeholder="np. 20px auto, 16px 0, 0"
                />
              </div>
            </div>

            {/* 5. Zaokrąglenie i Efekty */}
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Zaokrąglenie rogów (radius)
                </label>
                <div style="display: flex; gap: 6px;">
                  {['0px', '8px', '16px', '50%'].map((r) => (
                    <button
                      type="button"
                      class={`btn btn-secondary ${borderRadius() === r ? 'btn-primary' : ''}`}
                      style="flex: 1; padding: 4px; font-size: 11px;"
                      onClick={() => setBorderRadius(r)}
                    >
                      {r === '50%' ? 'Koło' : r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Cień i Obramowanie
                </label>
                <div style="display: flex; gap: 10px; align-items: center; margin-top: 4px;">
                  <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer;">
                    <input
                      type="checkbox"
                      checked={shadow()}
                      onChange={(e) => setShadow(e.currentTarget.checked)}
                      style="accent-color: var(--accent);"
                    />
                    <span>Głęboki cień</span>
                  </label>
                  <select
                    class="form-control"
                    value={border()}
                    onChange={(e) => setBorder(e.currentTarget.value)}
                    style="font-size: 11px; padding: 4px 8px; flex: 1;"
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
              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Tekst alternatywny (alt)
                </label>
                <input
                  type="text"
                  class="form-control"
                  value={altText()}
                  onInput={(e) => setAltText(e.currentTarget.value)}
                  placeholder="Krótki opis grafiki"
                />
              </div>

              <div>
                <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                  Podpis pod grafiką (caption)
                </label>
                <input
                  type="text"
                  class="form-control"
                  value={caption()}
                  onInput={(e) => setCaption(e.currentTarget.value)}
                  placeholder="Opcjonalny podpis"
                />
              </div>
            </div>

            {/* 7. Wygenerowany kod snippetu NVT */}
            <div>
              <label style="font-size: 11px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 4px; display: block;">
                Generowany Kod NVT
              </label>
              <pre
                style="background: rgba(0, 0, 0, 0.4); border: 1px solid var(--border); border-radius: 6px; padding: 10px; font-family: var(--font-mono); font-size: 11px; color: #a5b4fc; overflow-x: auto; margin: 0; white-space: pre-wrap; word-break: break-all;"
              >
                {generateSnippet().trim()}
              </pre>
            </div>
          </div>

          {/* Stopka modala */}
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" onClick={props.onClose}>
              Anuluj
            </button>
            <button
              type="button"
              class="btn btn-primary"
              style="display: inline-flex; align-items: center; gap: 6px;"
              onClick={handleInsert}
              disabled={!imageUrl().trim()}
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
