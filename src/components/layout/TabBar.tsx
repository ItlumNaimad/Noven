import { type Component } from 'solid-js';

export const TabBar: Component<{
  activeTab: string;
  onTabChange: (tab: string) => void;
}> = (props) => {
  const tabs = [
    { id: 'kanban', label: 'Kanban' },
    { id: 'sprints', label: 'Sprinty' },
    { id: 'charts', label: 'Wykresy' },
    { id: 'notes', label: 'Notatki (NVT)' }
  ];

  return (
    <div class="tab-bar">
      {tabs.map(tab => (
        <button 
          class={`tab-btn ${props.activeTab === tab.id ? 'active' : ''}`}
          onClick={() => props.onTabChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
};
