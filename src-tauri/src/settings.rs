use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AppSettings {
    pub general: GeneralSettings,
    pub appearance: AppearanceSettings,
    pub editor: EditorSettings,
    pub kanban: KanbanSettings,
    pub shortcuts: HashMap<String, String>,
    pub ai: AiSettings,
    pub advanced: AdvancedSettings,
    #[serde(default)]
    pub integrations: IntegrationsSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct GeneralSettings {
    pub language: String,
    pub start_with_last_project: bool,
    #[serde(alias = "startWithCockpit")]
    pub start_with_cockpit: bool,
    pub auto_save_interval_sec: u32,
    pub default_project_columns: Vec<String>,
    pub date_format: String,
    pub first_day_of_week: u8,
    pub minimize_to_tray: bool,
    pub launch_on_startup: bool,
    pub widget_enabled: bool,
    pub widget_position: (i32, i32),
    pub data_directory: String,
    pub backup_enabled: bool,
    pub backup_interval_hours: u32,
    pub backup_max_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AppearanceSettings {
    pub theme: String, // "dark" | "light" | "midnight"
    pub custom_theme_path: Option<String>,
    pub accent_color: String,
    pub font_family_ui: String,
    pub font_family_mono: String,
    pub font_size_base: u32,
    pub sidebar_position: String,
    pub animations_enabled: bool,
    pub animation_speed: f32,
    pub compact_mode: bool,
    pub graph_node_size: u32,
    pub graph_physics: GraphPhysicsSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct GraphPhysicsSettings {
    pub force_strength: f32,
    pub link_distance: f32,
    pub collision_radius: f32,
    pub alpha_decay: f32,
}

impl Default for GraphPhysicsSettings {
    fn default() -> Self {
        Self {
            force_strength: -300.0,
            link_distance: 100.0,
            collision_radius: 30.0,
            alpha_decay: 0.02,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct EditorSettings {
    pub font_family: String,
    pub font_size: u32,
    pub line_height: f32,
    pub tab_size: u32,
    pub word_wrap: bool,
    pub show_line_numbers: bool,
    pub auto_preview: bool,
    pub preview_position: String,
    pub spell_check: bool,
    pub spell_check_lang: String,
    pub auto_close_brackets: bool,
    pub highlight_current_line: bool,
    pub sync_scroll: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct KanbanSettings {
    pub card_size: String,
    pub show_description: bool,
    pub show_tags: bool,
    pub show_priority: bool,
    pub show_due_date: bool,
    pub show_estimated_time: bool,
    pub confirm_delete: bool,
    pub auto_archive_done: bool,
    pub auto_archive_after_days: u32,
    pub wip_limit_enabled: bool,
    pub wip_limit_default: u32,
    pub column_min_width: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AiSettings {
    pub enabled: bool,
    pub provider: String,
    #[serde(alias = "apiUrl")]
    pub api_url: String,
    #[serde(alias = "apiKey")]
    pub api_key: String,
    pub model: String,
    pub temperature: f32,
    #[serde(alias = "defaultTool")]
    pub default_tool: String,
    #[serde(alias = "cliPaths")]
    pub cli_paths: HashMap<String, String>,
    #[serde(alias = "defaultModel")]
    pub default_model: String,
    #[serde(alias = "contextMaxTokens")]
    pub context_max_tokens: u32,
    #[serde(alias = "sandboxMode")]
    pub sandbox_mode: bool,
    #[serde(alias = "showAiBlocksInEditor")]
    pub show_ai_blocks_in_editor: bool,
    #[serde(alias = "trackAiContributions")]
    pub track_ai_contributions: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AdvancedSettings {
    pub log_level: String,
    pub log_to_file: bool,
    pub max_undo_steps: u32,
    pub developer_tools: bool,
    pub custom_css_enabled: bool,
    pub custom_css_path: Option<String>,
    pub file_watcher_enabled: bool,
    pub file_watcher_debounce_ms: u32,
    pub database_vacuum_on_exit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(default)]
pub struct IntegrationsSettings {
    #[serde(alias = "githubPat")]
    pub github_pat: Option<String>,
    /// Wyłącza automatyczne wykrywanie sesji GitHub CLI (`gh auth token`), gdy brak PAT
    #[serde(alias = "githubDisableCli")]
    pub github_disable_cli: bool,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        let mut data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
        data_dir.push("noven");
        Self {
            language: "pl".to_string(),
            start_with_last_project: true,
            start_with_cockpit: true,
            auto_save_interval_sec: 30,
            default_project_columns: vec![
                "Backlog".to_string(),
                "To Do".to_string(),
                "In Progress".to_string(),
                "Review".to_string(),
                "Done".to_string(),
            ],
            date_format: "DD.MM.YYYY".to_string(),
            first_day_of_week: 1,
            minimize_to_tray: true,
            launch_on_startup: false,
            widget_enabled: false,
            widget_position: (100, 100),
            data_directory: data_dir.to_string_lossy().to_string(),
            backup_enabled: true,
            backup_interval_hours: 24,
            backup_max_count: 10,
        }
    }
}

impl Default for AppearanceSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            custom_theme_path: None,
            accent_color: "#6366f1".to_string(),
            font_family_ui: "Inter, system-ui, sans-serif".to_string(),
            font_family_mono: "JetBrains Mono, monospace".to_string(),
            font_size_base: 14,
            sidebar_position: "left".to_string(),
            animations_enabled: true,
            animation_speed: 1.0,
            compact_mode: false,
            graph_node_size: 8,
            graph_physics: GraphPhysicsSettings {
                force_strength: -300.0,
                link_distance: 100.0,
                collision_radius: 30.0,
                alpha_decay: 0.02,
            },
        }
    }
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            font_family: "JetBrains Mono, monospace".to_string(),
            font_size: 14,
            line_height: 1.6,
            tab_size: 4,
            word_wrap: true,
            show_line_numbers: false,
            auto_preview: true,
            preview_position: "right".to_string(),
            spell_check: true,
            spell_check_lang: "pl".to_string(),
            auto_close_brackets: true,
            highlight_current_line: true,
            sync_scroll: true,
        }
    }
}

impl Default for KanbanSettings {
    fn default() -> Self {
        Self {
            card_size: "normal".to_string(),
            show_description: true,
            show_tags: true,
            show_priority: true,
            show_due_date: true,
            show_estimated_time: false,
            confirm_delete: true,
            auto_archive_done: false,
            auto_archive_after_days: 7,
            wip_limit_enabled: false,
            wip_limit_default: 5,
            column_min_width: 280,
        }
    }
}

impl Default for AiSettings {
    fn default() -> Self {
        let mut cli_paths = HashMap::new();
        cli_paths.insert("antigravity".to_string(), "antigravity".to_string());
        cli_paths.insert("freebuff".to_string(), "freebuff".to_string());
        cli_paths.insert("kimi".to_string(), "kimi".to_string());
        cli_paths.insert("qodex".to_string(), "qodex".to_string());

        Self {
            enabled: true,
            provider: "ollama".to_string(),
            api_url: "http://localhost:11434/v1".to_string(),
            api_key: String::new(),
            model: "llama3.2".to_string(),
            temperature: 0.7,
            default_tool: "antigravity".to_string(),
            cli_paths,
            default_model: "llama3.2".to_string(),
            context_max_tokens: 8000,
            sandbox_mode: true,
            show_ai_blocks_in_editor: true,
            track_ai_contributions: true,
        }
    }
}

impl Default for AdvancedSettings {
    fn default() -> Self {
        Self {
            log_level: "info".to_string(),
            log_to_file: false,
            max_undo_steps: 50,
            developer_tools: false,
            custom_css_enabled: false,
            custom_css_path: None,
            file_watcher_enabled: true,
            file_watcher_debounce_ms: 500,
            database_vacuum_on_exit: false,
        }
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        let mut shortcuts = HashMap::new();
        shortcuts.insert("global.command_palette".to_string(), "Ctrl+K".to_string());
        shortcuts.insert("global.settings".to_string(), "Ctrl+,".to_string());
        shortcuts.insert("global.new_project".to_string(), "Ctrl+N".to_string());
        shortcuts.insert("global.quick_task".to_string(), "Ctrl+Shift+N".to_string());
        shortcuts.insert("global.undo".to_string(), "Ctrl+Z".to_string());
        shortcuts.insert("global.redo".to_string(), "Ctrl+Shift+Z".to_string());
        shortcuts.insert("nav.kanban".to_string(), "Alt+1".to_string());
        shortcuts.insert("nav.notes".to_string(), "Alt+2".to_string());
        shortcuts.insert("nav.charts".to_string(), "Alt+3".to_string());
        shortcuts.insert("nav.graph".to_string(), "Alt+4".to_string());
        shortcuts.insert("nav.sprints".to_string(), "Alt+5".to_string());
        shortcuts.insert("editor.save".to_string(), "Ctrl+S".to_string());
        shortcuts.insert("editor.toggle_preview".to_string(), "Ctrl+P".to_string());

        Self {
            general: GeneralSettings::default(),
            appearance: AppearanceSettings::default(),
            editor: EditorSettings::default(),
            kanban: KanbanSettings::default(),
            shortcuts,
            ai: AiSettings::default(),
            advanced: AdvancedSettings::default(),
            integrations: IntegrationsSettings::default(),
        }
    }
}

pub fn get_settings_path() -> PathBuf {
    let mut dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("noven");
    fs::create_dir_all(&dir).ok();
    dir.push("settings.json");
    dir
}

pub fn load_settings() -> AppSettings {
    let path = get_settings_path();
    if path.exists() {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(settings) = serde_json::from_str::<AppSettings>(&content) {
                return settings;
            }
        }
    }
    let default = AppSettings::default();
    save_settings(&default).ok();
    default
}

pub fn save_settings(settings: &AppSettings) -> Result<(), std::io::Error> {
    let path = get_settings_path();
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    fs::write(path, json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_default_settings_serialization() {
        let settings = AppSettings::default();
        let json = serde_json::to_string_pretty(&settings).expect("Serialization failed");
        let deserialized: AppSettings =
            serde_json::from_str(&json).expect("Deserialization failed");
        assert_eq!(settings, deserialized);
        assert_eq!(settings.appearance.theme, "dark");
        assert_eq!(settings.general.language, "pl");
        assert!(settings.shortcuts.contains_key("global.command_palette"));
    }
}
