import { type Component, createSignal, createEffect, onCleanup, For, Show, onMount } from 'solid-js';
import { confirmAction } from '../../stores/confirmStore';
import { toastStore } from '../../services/toastStore';
import { Users, Plus, Pencil, Trash2, X, Sparkles, Mail, Palette, Image as ImageIcon } from 'lucide-solid';
import {
  teamMembers,
  loadTeamMembers,
  addTeamMember,
  editTeamMember,
  removeTeamMember,
  getInitials,
} from '../../stores/teamStore';
import type { TeamMember } from '../../types/kanban';
import '../../styles/modal.css';
import '../../styles/team.css';

interface TeamModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const AVATAR_COLORS = [
  '#6366f1', // Indigo
  '#3b82f6', // Blue
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#84cc16', // Lime
  '#eab308', // Yellow
  '#f97316', // Orange
  '#ef4444', // Red
  '#ec4899', // Pink
  '#a855f7', // Purple
];

const PRESET_ROLES = [
  'Lead Developer',
  'Frontend Specialist',
  'Backend Specialist',
  'Fullstack Developer',
  'UI/UX Designer',
  'Product Owner',
  'QA Tester',
  'DevOps Engineer',
];

export const TeamModal: Component<TeamModalProps> = (props) => {
  const [isAdding, setIsAdding] = createSignal(false);
  const [editingMember, setEditingMember] = createSignal<TeamMember | null>(null);
  const [isSaving, setIsSaving] = createSignal(false);

  // Form signals
  const [name, setName] = createSignal('');
  const [role, setRole] = createSignal(PRESET_ROLES[0]);
  const [email, setEmail] = createSignal('');
  const [avatarColor, setAvatarColor] = createSignal(AVATAR_COLORS[0]);
  const [avatarUrl, setAvatarUrl] = createSignal('');

  onMount(() => {
    loadTeamMembers();
  });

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

  const resetForm = () => {
    setName('');
    setRole(PRESET_ROLES[0]);
    setEmail('');
    setAvatarColor(AVATAR_COLORS[0]);
    setAvatarUrl('');
    setIsAdding(false);
    setEditingMember(null);
  };

  const startEdit = (member: TeamMember) => {
    setEditingMember(member);
    setName(member.name);
    setRole(member.role);
    setEmail(member.email || '');
    setAvatarColor(member.avatar_color);
    setAvatarUrl(member.avatar_url || '');
    setIsAdding(true);
  };

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!name().trim() || isSaving()) return;

    setIsSaving(true);
    try {
      const edit = editingMember();
      if (edit) {
        await editTeamMember(
          edit.id,
          name().trim(),
          role().trim(),
          email().trim() || undefined,
          avatarColor(),
          avatarUrl().trim() || undefined
        );
      } else {
        await addTeamMember(
          name().trim(),
          role().trim(),
          email().trim() || undefined,
          avatarColor(),
          avatarUrl().trim() || undefined
        );
      }
      resetForm();
    } catch (err) {
      console.error('Failed to save team member:', err);
      toastStore.error(`Nie udało się zapisać członka zespołu: ${err}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (await confirmAction({ title: 'Usuń członka zespołu', message: 'Czy na pewno chcesz usunąć tego członka zespołu?', confirmLabel: 'Usuń', variant: 'danger' })) {
      try {
        await removeTeamMember(id);
      } catch (err) {
        console.error('Failed to delete member:', err);
        toastStore.error(`Nie udało się usunąć członka zespołu: ${err}`);
      }
    }
  };

  return (
    <Show when={props.isOpen}>
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content team-modal-window" onClick={(e) => e.stopPropagation()}>
          <div class="modal-header">
            <h2 class="modal-title team-modal-header-title">
              <div class="team-header-icon-box">
                <Users size={18} color="#6366f1" />
              </div>
              <span>Pokład Załogi Projektu</span>
            </h2>
            <button class="modal-close" onClick={props.onClose} aria-label="Zamknij">
              <X size={18} />
            </button>
          </div>

          <div class="modal-body team-modal-body">
            <Show
              when={!isAdding()}
              fallback={
                <form onSubmit={handleSave} class="team-member-form">
                  <div class="team-form-heading">
                    <Sparkles size={14} class="heading-icon" />
                    <span>{editingMember() ? 'Edytuj Członka Załogi' : 'Dodaj Nowego Członka Załogi'}</span>
                  </div>

                  <div class="form-group">
                    <label>Imię i Nazwisko / Pseudonim *</label>
                    <input
                      type="text"
                      class="form-control"
                      placeholder="np. Jan Kowalski"
                      value={name()}
                      onInput={(e) => setName(e.currentTarget.value)}
                      required
                      autofocus
                    />
                  </div>

                  <div class="form-group">
                    <label>Rola w Zespole</label>
                    <div style="display: flex; gap: 8px;">
                      <input
                        type="text"
                        class="form-control"
                        placeholder="Rola"
                        value={role()}
                        onInput={(e) => setRole(e.currentTarget.value)}
                        list="roles-list"
                        required
                      />
                      <datalist id="roles-list">
                        <For each={PRESET_ROLES}>
                          {(r) => <option value={r} />}
                        </For>
                      </datalist>
                    </div>
                  </div>

                  <div class="form-group">
                    <label style="display: flex; align-items: center; gap: 5px;">
                      <Mail size={12} />
                      <span>E-mail (opcjonalny)</span>
                    </label>
                    <input
                      type="email"
                      class="form-control"
                      placeholder="jan@example.com"
                      value={email()}
                      onInput={(e) => setEmail(e.currentTarget.value)}
                    />
                  </div>

                  <div class="form-group">
                    <label style="display: flex; align-items: center; gap: 5px;">
                      <Palette size={12} />
                      <span>Kolor Sygnatury Awatara</span>
                    </label>
                    <div class="color-swatch-list">
                      <For each={AVATAR_COLORS}>
                        {(c) => (
                          <div
                            class={`color-swatch ${avatarColor() === c ? 'active' : ''}`}
                            style={{ background: c }}
                            onClick={() => setAvatarColor(c)}
                          />
                        )}
                      </For>
                      <input
                        type="color"
                        value={avatarColor()}
                        onInput={(e) => setAvatarColor(e.currentTarget.value)}
                        class="custom-color-input"
                        title="Wybierz niestandardowy kolor"
                      />
                    </div>
                  </div>

                  <div class="form-group">
                    <label style="display: flex; align-items: center; gap: 5px;">
                      <ImageIcon size={12} />
                      <span>Zdjęcie / URL Awatara (opcjonalne)</span>
                    </label>
                    <input
                      type="text"
                      class="form-control"
                      placeholder="https://... lub pozostaw puste dla inicjałów"
                      value={avatarUrl()}
                      onInput={(e) => setAvatarUrl(e.currentTarget.value)}
                    />
                  </div>

                  {/* Podgląd awatara */}
                  <div class="avatar-preview-box">
                    <div
                      class="team-avatar"
                      style={{
                        background: avatarColor(),
                        'box-shadow': `0 0 14px ${avatarColor()}66`,
                      }}
                    >
                      <Show
                        when={avatarUrl().trim()}
                        fallback={<span>{getInitials(name() || 'Nowy Członek')}</span>}
                      >
                        <img src={avatarUrl().trim()} alt={name()} onError={(e) => (e.currentTarget.style.display = 'none')} />
                      </Show>
                    </div>
                    <div>
                      <div class="avatar-preview-name">
                        {name() || 'Podgląd profilu członka'}
                      </div>
                      <div class="avatar-preview-meta">
                        {role() || 'Rola'} • {email() || 'brak adresu e-mail'}
                      </div>
                    </div>
                  </div>

                  <div class="team-form-actions">
                    <button type="button" class="btn btn-secondary" onClick={resetForm}>
                      Anuluj
                    </button>
                    <button type="submit" class="btn btn-primary" disabled={isSaving() || !name().trim()}>
                      {isSaving() ? 'Zapisywanie...' : editingMember() ? 'Zapisz Zmiany' : 'Dodaj do Zespołu'}
                    </button>
                  </div>
                </form>
              }
            >
              <div class="team-toolbar-row">
                <span class="team-count-label">
                  Łącznie: <strong>{teamMembers().length}</strong> członków załogi
                </span>
                <button
                  class="btn btn-primary team-add-btn"
                  onClick={() => setIsAdding(true)}
                >
                  <Plus size={14} />
                  <span>Dodaj Osobę</span>
                </button>
              </div>

              <div class="team-list">
                <Show
                  when={teamMembers().length > 0}
                  fallback={
                    <div class="team-empty-state">
                      <Users size={28} />
                      <p>Brak członków zespołu. Dodaj pierwszą osobę, aby móc przypisywać zadania na tablicach i terminarzu.</p>
                    </div>
                  }
                >
                  <For each={teamMembers()}>
                    {(member) => (
                      <div class="team-member-card">
                        <div class="team-member-info">
                          <div
                            class="team-avatar"
                            style={{
                              background: member.avatar_color,
                              'box-shadow': `0 0 10px ${member.avatar_color}55`,
                            }}
                          >
                            <Show
                              when={member.avatar_url}
                              fallback={<span>{getInitials(member.name)}</span>}
                            >
                              <img src={member.avatar_url!} alt={member.name} onError={(e) => (e.currentTarget.style.display = 'none')} />
                            </Show>
                          </div>
                          <div class="team-member-details">
                            <span class="team-member-name">{member.name}</span>
                            <div class="team-member-meta">
                              <span class="team-role-badge">{member.role}</span>
                              <Show when={member.email}>
                                <span class="team-email-text">{member.email}</span>
                              </Show>
                            </div>
                          </div>
                        </div>

                        <div class="team-actions">
                          <button
                            class="team-action-btn"
                            title="Edytuj profil"
                            onClick={() => startEdit(member)}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            class="team-action-btn delete"
                            title="Usuń z zespołu"
                            onClick={() => handleDelete(member.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </For>
                </Show>
              </div>
            </Show>
          </div>

          <div class="modal-footer">
            <button class="btn btn-secondary" onClick={props.onClose}>
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
};

