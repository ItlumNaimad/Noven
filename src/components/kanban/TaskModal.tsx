import { type Component, createSignal } from 'solid-js';
import type { Task, Priority } from '../../types/kanban';
import '../../styles/modal.css';

interface TaskModalProps {
  task: Task;
  onClose: () => void;
  onSave: (task: Task) => void;
}

export const TaskModal: Component<TaskModalProps> = (props) => {
  const [title, setTitle] = createSignal(props.task.title);
  const [description, setDescription] = createSignal(props.task.description);
  const [priority, setPriority] = createSignal<Priority>(props.task.priority);
  const [dueDate, setDueDate] = createSignal(props.task.due_date || '');

  const handleSave = () => {
    props.onSave({
      ...props.task,
      title: title(),
      description: description(),
      priority: priority(),
      due_date: dueDate() || null,
    });
  };

  return (
    <div class="modal-overlay" onClick={props.onClose}>
      <div class="modal-content" onClick={(e) => e.stopPropagation()}>
        <div class="modal-header">
          <h2 class="modal-title">Szczegóły Zadania</h2>
          <button class="modal-close" onClick={props.onClose}>&times;</button>
        </div>
        
        <div class="modal-body">
          <div class="form-group">
            <label>Tytuł</label>
            <input 
              type="text" 
              class="form-control" 
              value={title()} 
              onInput={(e) => setTitle(e.currentTarget.value)} 
            />
          </div>
          
          <div class="form-group">
            <label>Opis</label>
            <textarea 
              class="form-control" 
              value={description()} 
              onInput={(e) => setDescription(e.currentTarget.value)}
              placeholder="Dodaj szczegółowy opis..."
            />
          </div>
          
          <div style="display: flex; gap: 16px;">
            <div class="form-group" style="flex: 1;">
              <label>Priorytet</label>
              <select 
                class="form-control" 
                value={priority()} 
                onChange={(e) => setPriority(e.currentTarget.value as Priority)}
              >
                <option value="none">Brak</option>
                <option value="low">Niski</option>
                <option value="medium">Średni</option>
                <option value="high">Wysoki</option>
                <option value="critical">Krytyczny</option>
              </select>
            </div>
            
            <div class="form-group" style="flex: 1;">
              <label>Termin (Due Date)</label>
              <input 
                type="date" 
                class="form-control" 
                value={dueDate()} 
                onInput={(e) => setDueDate(e.currentTarget.value)} 
              />
            </div>
          </div>
        </div>
        
        <div class="modal-footer">
          <button class="btn btn-secondary" onClick={props.onClose}>Anuluj</button>
          <button class="btn btn-primary" onClick={handleSave}>Zapisz Zmiany</button>
        </div>
      </div>
    </div>
  );
};
