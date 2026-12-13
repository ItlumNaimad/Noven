export interface GeneralSettings {
  language: string;
  start_with_last_project: boolean;
  start_with_cockpit?: boolean;
  auto_save_interval_sec: number;
  default_project_columns: string[];
  date_format: string;
  first_day_of_week: number;
  minimize_to_tray: boolean;
  launch_on_startup: boolean;
  widget_enabled: boolean;
  widget_position: [number, number];
  data_directory: string;
  backup_enabled: boolean;
  backup_interval_hours: number;
  backup_max_count: number;
}

export interface GraphPhysicsSettings {
  force_strength: number;
  link_distance: number;
  collision_radius: number;
  alpha_decay: number;
}

export interface AppearanceSettings {
  theme: 'dark' | 'light' | 'midnight' | string;
  custom_theme_path?: string | null;
  accent_color: string;
  font_family_ui: string;
  font_family_mono: string;
  font_size_base: number;
  sidebar_position: 'left' | 'right' | string;
  animations_enabled: boolean;
  animation_speed: number;
  compact_mode: boolean;
  graph_node_size: number;
  graph_physics: GraphPhysicsSettings;
}

export interface EditorSettings {
  font_family: string;
  font_size: number;
  line_height: number;
  tab_size: number;
  word_wrap: boolean;
  show_line_numbers: boolean;
  auto_preview: boolean;
  preview_position: 'right' | 'bottom' | string;
  spell_check: boolean;
  spell_check_lang: string;
  auto_close_brackets: boolean;
  highlight_current_line: boolean;
  sync_scroll: boolean;
}

export interface KanbanSettings {
  card_size: 'compact' | 'normal' | 'detailed' | string;
  show_description: boolean;
  show_tags: boolean;
  show_priority: boolean;
  show_due_date: boolean;
  show_estimated_time: boolean;
  confirm_delete: boolean;
  auto_archive_done: boolean;
  auto_archive_after_days: number;
  wip_limit_enabled: boolean;
  wip_limit_default: number;
  column_min_width: number;
}

export interface AiSettings {
  enabled: boolean;
  provider: 'ollama' | 'openai_compatible' | 'openai' | 'deepseek' | 'openrouter' | string;
  api_url: string;
  api_key: string;
  model: string;
  temperature: number;
  default_tool: string;
  cli_paths: Record<string, string>;
  default_model: string;
  context_max_tokens: number;
  sandbox_mode: boolean;
  show_ai_blocks_in_editor: boolean;
  track_ai_contributions: boolean;
}

export interface AdvancedSettings {
  log_level: string;
  log_to_file: boolean;
  max_undo_steps: number;
  developer_tools: boolean;
  custom_css_enabled: boolean;
  custom_css_path?: string | null;
  file_watcher_enabled: boolean;
  file_watcher_debounce_ms: number;
  database_vacuum_on_exit: boolean;
}

export interface AppSettings {
  general: GeneralSettings;
  appearance: AppearanceSettings;
  editor: EditorSettings;
  kanban: KanbanSettings;
  shortcuts: Record<string, string>;
  ai: AiSettings;
  advanced: AdvancedSettings;
}
