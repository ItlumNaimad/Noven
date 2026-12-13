use noven_core::{locks, source::Source, LockEntry};
use noven_nvt_core::{AstNode, Lexer, Parser, Renderer};
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IdeStatusResponse {
    pub app_name: String,
    pub identifier: String,
    pub version: String,
    pub source: String,
    pub active_locks_count: usize,
    pub nvt_core_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct NvtPreviewResult {
    pub html: String,
    pub node_count: usize,
    pub directive_count: usize,
    pub task_count: usize,
    pub parse_ms: f64,
}

fn collect_ast_metrics(node: &AstNode, node_count: &mut usize, directive_count: &mut usize, task_count: &mut usize) {
    *node_count += 1;
    match node {
        AstNode::Document(children)
        | AstNode::Paragraph(children)
        | AstNode::List(children)
        | AstNode::ListItem(children)
        | AstNode::EnumList(children)
        | AstNode::Bold(children)
        | AstNode::Italic(children)
        | AstNode::Strikethrough(children)
        | AstNode::Underline(children) => {
            for child in children {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Heading { content, .. }
        | AstNode::EnumItem(_, content)
        | AstNode::SizePlus(_, content)
        | AstNode::SizeMinus(_, content)
        | AstNode::ColoredText { content, .. }
        | AstNode::TextAlign { content, .. } => {
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Checkbox { content, .. } => {
            *task_count += 1;
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::Callout { content, .. } => {
            *directive_count += 1;
            for child in content {
                collect_ast_metrics(child, node_count, directive_count, task_count);
            }
        }
        AstNode::LiveWidget { .. } => {
            *directive_count += 1;
        }
        AstNode::Table { rows, .. } => {
            for row in rows {
                for cell in row {
                    for child in &cell.content {
                        collect_ast_metrics(child, node_count, directive_count, task_count);
                    }
                }
            }
        }
        AstNode::HorizontalRule(_)
        | AstNode::VerticalRule(_)
        | AstNode::CodeBlock(_, _)
        | AstNode::LiveEvent(_)
        | AstNode::PointLink(_)
        | AstNode::RawBlock(_)
        | AstNode::ModuleHeader(_)
        | AstNode::FontBase(_)
        | AstNode::Text(_)
        | AstNode::LineBreak
        | AstNode::InlineCode(_)
        | AstNode::MermaidBlock(_) => {}
    }
}

pub fn build_ide_status() -> IdeStatusResponse {
    let active_locks = locks::list_active_locks();
    IdeStatusResponse {
        app_name: "Noven IDE".to_string(),
        identifier: "app.noven.ide".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        source: Source::NovenIde.to_string(),
        active_locks_count: active_locks.len(),
        nvt_core_ready: true,
    }
}

pub fn render_nvt_preview_core(content: &str) -> NvtPreviewResult {
    let started = Instant::now();
    let mut lexer = Lexer::new(content);
    let tokens = lexer.tokenize();
    let ast = Parser::parse(tokens);
    let html = Renderer::render(&ast);

    let mut node_count = 0usize;
    let mut directive_count = 0usize;
    let mut task_count = 0usize;
    collect_ast_metrics(&ast, &mut node_count, &mut directive_count, &mut task_count);

    NvtPreviewResult {
        html,
        node_count,
        directive_count,
        task_count,
        parse_ms: started.elapsed().as_secs_f64() * 1000.0,
    }
}

pub fn check_ide_resource_lock(resource: &str) -> Option<LockEntry> {
    let ide_actor = Source::NovenIde.to_string();
    locks::is_resource_locked(resource, Some(&ide_actor))
}

pub mod commands {
    use super::*;

    #[tauri::command]
    pub fn get_ide_status() -> IdeStatusResponse {
        build_ide_status()
    }

    #[tauri::command]
    pub fn parse_nvt_preview(content: String) -> NvtPreviewResult {
        render_nvt_preview_core(&content)
    }

    #[tauri::command]
    pub fn list_active_locks() -> Vec<LockEntry> {
        locks::list_active_locks()
    }

    #[tauri::command]
    pub fn check_resource_lock(resource: String) -> Option<LockEntry> {
        check_ide_resource_lock(&resource)
    }
}

pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_ide_status,
            commands::parse_nvt_preview,
            commands::list_active_locks,
            commands::check_resource_lock
        ])
        .run(tauri::generate_context!())
        .expect("error while running Noven IDE tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::{Mutex, OnceLock};

    fn locks_env_mutex() -> &'static Mutex<()> {
        static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
        LOCK.get_or_init(|| Mutex::new(()))
    }

    #[test]
    fn test_get_ide_status_uses_noven_ide_source() {
        let _guard = locks_env_mutex().lock().unwrap();
        let status = build_ide_status();
        assert_eq!(status.app_name, "Noven IDE");
        assert_eq!(status.identifier, "app.noven.ide");
        assert_eq!(status.source, "noven_ide");
        assert!(status.nvt_core_ready);
    }

    #[test]
    fn test_parse_nvt_preview_without_database() {
        let sample = "# Architektura IDE\n+[ ] Zadanie testowe\nkanban{group=\"ide\"}\nnote{info}\nTreść\nnote{end}\n";
        let preview = render_nvt_preview_core(sample);
        assert!(preview.html.contains("Architektura IDE"));
        assert!(preview.html.contains("nvt-checkbox"));
        assert!(preview.node_count >= 4);
        assert!(preview.task_count >= 1);
        assert!(preview.directive_count >= 1);
    }

    #[test]
    fn test_check_resource_lock_with_temp_locks_dir() {
        let _guard = locks_env_mutex().lock().unwrap();
        let temp_dir = std::env::temp_dir().join(format!(
            "noven_ide_locks_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let prev_env = std::env::var_os("NOVEN_LOCKS_DIR");
        std::env::set_var("NOVEN_LOCKS_DIR", &temp_dir);

        locks::acquire_lock("apps/noven-ide/src/", "kimi", Some(3600), true).unwrap();
        let lock = check_ide_resource_lock("apps/noven-ide/src/App.tsx");
        assert!(lock.is_some());
        assert_eq!(lock.unwrap().locked_by, "kimi");

        locks::acquire_lock("notes/ide.nvt", "noven_ide", Some(3600), true).unwrap();
        let own_lock = check_ide_resource_lock("notes/ide.nvt");
        assert!(own_lock.is_none());

        if let Some(prev) = prev_env {
            std::env::set_var("NOVEN_LOCKS_DIR", prev);
        } else {
            std::env::remove_var("NOVEN_LOCKS_DIR");
        }
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
