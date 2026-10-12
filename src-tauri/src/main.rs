// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use app_lib::db::connection::Database;

fn main() {
    let db = Database::new().expect("Failed to initialize database");

    // Uruchomienie lokalnego serwera API dla CLI i narzędzi MCP (AGENTS.md)
    let api_db = db.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = app_lib::api_server::start_api_server(api_db).await {
            eprintln!("Błąd uruchamiania serwera API: {}", e);
        }
    });

    let watcher_db = db.clone();

    tauri::Builder::default()
        .setup(move |app| {
            app_lib::sync::watcher::start_vault_watcher(app.handle().clone(), watcher_db);
            Ok(())
        })
        .manage(db)
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(app_lib::commands::get_handlers())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
