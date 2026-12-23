// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use app_lib::context::ActiveContextStore;
use app_lib::db::connection::Database;
use app_lib::events::EventBus;
use tauri::Manager;

pub fn should_start_minimized<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().any(|arg| arg.as_ref().trim() == "--minimized")
}

fn main() {
    let start_minimized = should_start_minimized(std::env::args().skip(1));

    let db = Database::new().unwrap_or_else(|e| {
        eprintln!(
            "Ostrzeżenie: Nie udało się otworzyć bazy dyskowej ({}), przełączanie na bazę in-memory dla trybu standalone",
            e
        );
        Database::new_in_memory().expect("Failed to initialize in-memory database")
    });
    let event_bus = EventBus::new(200);
    let active_context = ActiveContextStore::new();

    let api_db = db.clone();
    let api_bus = event_bus.clone();
    let api_ctx = active_context.clone();
    let watcher_db = db.clone();

    tauri::Builder::default()
        .setup(move |app| {
            let handle = app.handle().clone();
            api_bus.set_app_handle(handle.clone());
            let server_bus = api_bus.clone();

            // Uruchomienie lokalnego serwera API (REST + WebSocket) dla CLI i agentów AI (AGENTS.md)
            tauri::async_runtime::spawn(async move {
                if let Err(e) = app_lib::api_server::start_api_server(api_db, server_bus, api_ctx, Some(handle)).await {
                    eprintln!("Błąd uruchamiania serwera API: {}", e);
                }
            });

            app_lib::sync::watcher::start_vault_watcher(app.handle().clone(), watcher_db);

            // Upewnij się, że okno główne jest widoczne lub ukryte przy --minimized
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(Some(ext_file)) = app_lib::commands::note_commands::get_startup_external_file() {
                    let _ = win.set_title(&format!("Noven Lite — {}", ext_file.file_name));
                }
                if start_minimized {
                    let _ = win.hide();
                } else {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }

            Ok(())
        })
        .manage(db)
        .manage(event_bus)
        .manage(active_context)
        .plugin(tauri_plugin_log::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(app_lib::commands::get_handlers())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_should_start_minimized_flag() {
        assert!(!should_start_minimized(["--flag", "note.nvt"]));
        assert!(should_start_minimized(["--minimized"]));
        assert!(should_start_minimized(["--foo", "--minimized", "bar"]));
    }
}
