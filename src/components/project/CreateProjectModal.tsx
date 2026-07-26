import { type Component, createSignal, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { invoke } from '@tauri-apps/api/core';
import '../../styles/modal.css';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const CreateProjectModal: Component<CreateProjectModalProps> = (props) => {
  const [name, setName] = createSignal('');
  const [desc, setDesc] = createSignal('');

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (!name().trim()) return;
    
    try {
      await invoke('create_project', { name: name().trim(), shortDesc: desc().trim() });
      setName('');
      setDesc('');
      props.onSuccess();
      props.onClose();
    } catch (err) {
      console.error('Failed to create project:', err);
      alert('Błąd podczas tworzenia projektu');
    }
  };

  return (
    <Show when={props.isOpen}>
      <Portal>
        <div class="modal-overlay" onClick={props.onClose}>
          <div class="modal-content" onClick={e => e.stopPropagation()}>
            <div class="modal-header">
              <h3 class="modal-title">Nowy Projekt</h3>
              <button class="modal-close" onClick={props.onClose}>✕</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div class="modal-body">
                <div class="project-graphic-placeholder">
                  <span class="graphic-icon">📸</span>
                  <span class="graphic-text">Wybierz grafikę projektu<br/><small>(Kliknij by zmienić - wkrótce)</small></span>
                </div>
                
                <div class="form-group">
                  <label>Nazwa projektu</label>
                  <input 
                    class="form-control"
                    type="text" 
                    value={name()} 
                    onInput={e => setName(e.target.value)} 
                    placeholder="Np. E-commerce v2" 
                    required 
                    autofocus
                  />
                </div>
                
                <div class="form-group">
                  <label>Krótki opis</label>
                  <textarea 
                    class="form-control"
                    value={desc()} 
                    onInput={e => setDesc(e.target.value)} 
                    placeholder="Główne cele, tagi, lub notatka..." 
                  ></textarea>
                </div>
              </div>
              
              <div class="modal-footer">
                <button type="button" class="btn btn-secondary" onClick={props.onClose}>Anuluj</button>
                <button type="submit" class="btn btn-primary">Utwórz projekt</button>
              </div>
            </form>
          </div>
        </div>
      </Portal>
    </Show>
  );
};
