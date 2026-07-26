import type { Component } from 'solid-js';
import '../../styles/modal.css'; // Shared styles for context panel are here

export const ProjectContextPanel: Component = () => {
  return (
    <div class="context-panel">
      <span class="context-label">Filtry:</span>
      <select class="form-control" style="max-width: 150px;">
        <option>Wszystkie Grupy</option>
      </select>
      <select class="form-control" style="max-width: 150px;">
        <option>Wszystkie Tagi</option>
      </select>
      <select class="form-control" style="max-width: 150px;">
        <option>Każdy Priorytet</option>
      </select>
    </div>
  );
};
