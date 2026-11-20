// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use app_lib::db::connection::Database;
use app_lib::events::EventBus;
use tauri::Manager;

fn main() {
    let db = Database::new().expect("Failed to initialize database");
    let event_bus = EventBus::new(200);

    let api_db = db.clone();
    let api_bus = event_bus.clone();
    let watcher_db = db.clone();

    tauri::Builder::default()
        .setup(move |app| {
            let handle = app.handle().clone();
            api_bus.set_app_handle(handle.clone());
            let server_bus = api_bus.clone();

            // Uruchomienie lokalnego serwera API (REST + WebSocket) dla CLI i agentów AI (AGENTS.md)
            tauri::async_runtime::spawn(async move {
                if let Err(e) = app_lib::api_server::start_api_server(api_db, server_bus, Some(handle)).await {
                    eprintln!("Błąd uruchamiania serwera API: {}", e);
                }
            });

            app_lib::sync::watcher::start_vault_watcher(app.handle().clone(), watcher_db);

            // Upewnij się, że okno główne jest widoczne, przywrócone i na wierzchu
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }

            Ok(())
        })
        .manage(db)
        .manage(event_bus)
        .plugin(tauri_plugin_log::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(app_lib::commands::get_handlers())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
