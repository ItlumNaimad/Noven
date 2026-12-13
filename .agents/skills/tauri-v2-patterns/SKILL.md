---
name: tauri-v2-patterns
description: >-
  Provides Tauri v2 backend guidelines, command signatures, state management, event bus synchronization, and desktop capability rules for the Noven Rust backend. Use this skill when implementing or refactoring Rust backend commands, Tauri plugins, or IPC communication.
---

# Tauri v2 Backend & IPC Guidelines for Noven

This skill documents established patterns and best practices for the Tauri v2 Rust backend in the Noven project.

---

## 1. Tauri v2 State Management

1. **State Registration**:
   - In Tauri 2, managed state is registered in the application builder via `.manage(...)`.
   - Never wrap `Mutex<T>` inside an extra `Arc<...>`; Tauri's `app.manage()` handles shared thread-safe ownership internally.
   - Example from Noven:
     ```rust
     // In main.rs or lib.rs:
     app.manage(DatabaseState(Mutex::new(db_connection)));
     ```

2. **`std::sync::Mutex` vs Async Mutex**:
   - **Default**: Use `std::sync::Mutex` for synchronizing access to SQLite or in-memory state.
   - Lock inside the command function, perform the required work, and drop the lock as early as possible.
   - **Crucial Rule**: Never hold a lock across an `.await` point in async functions. If an async call is necessary, perform I/O first, then acquire the lock briefly to write/read.

3. **Command Signature Pattern**:
   ```rust
   use tauri::State;
   use crate::db::connection::Database;

   #[tauri::command]
   pub async fn get_project_tasks(
       db: State<'_, Database>,
       project_id: String,
   ) -> Result<Vec<Task>, String> {
       db.list_tasks_by_project(&project_id)
           .map_err(|e| format!("Failed to load tasks: {e}"))
   }
   ```

---

## 2. Bidirectional Event Bus (Rust ↔ SolidJS)

1. **Emitting Events from Rust**:
   - Use `app_handle.emit("event-name", payload)` to broadcast state changes to the SolidJS frontend.
   - Standard Noven events:
     - `task-created` / `task-moved` / `task-deleted`
     - `note-updated` / `note-file-changed`
     - `sprint-started` / `sprint-ended`
     - `theme-changed`

   ```rust
   use tauri::Emitter;

   #[tauri::command]
   pub async fn move_task(
       app: tauri::AppHandle,
       db: State<'_, Database>,
       task_id: String,
       target_column_id: String,
   ) -> Result<(), String> {
       let updated_task = db.move_task(&task_id, &target_column_id, "ui")
           .map_err(|e| e.to_string())?;

       // Broadcast to all frontend listeners
       app.emit("task-moved", &updated_task)
           .map_err(|e| e.to_string())?;

       Ok(())
   }
   ```

2. **Frontend Consumption**:
   - In SolidJS stores/services:
     ```ts
     import { listen } from "@tauri-apps/api/event";

     listen<Task>("task-moved", (event) => {
       taskStore.updateTaskInStore(event.payload);
     });
     ```

---

## 3. Capabilities & Permissions in Tauri v2

- Tauri v2 replaces the old v1 allowlist with **Capabilities** (defined in `apps/noven-app/src-tauri/capabilities/` or `apps/noven-app/src-tauri/tauri.conf.json`, and analogously under `apps/noven-ide/src-tauri/`).
- Ensure all custom commands are properly registered in `invoke_handler` in `lib.rs`:
  ```rust
  .invoke_handler(tauri::generate_handler![
      commands::task_commands::create_task,
      commands::task_commands::move_task,
      // ...
  ])
  ```
- Windows, trays, and shortcuts must be configured via capabilities or permissions files (e.g. `core:default`, `shell:allow-open`).

---

## 4. Cross-Platform File Paths & App Data

- Avoid hardcoded Unix-style paths like `~/.noven`.
- On Windows, Noven data resides in `%APPDATA%/noven`.
- Use `dirs::data_dir()` or Tauri's path resolver:
  ```rust
  let mut app_dir = dirs::data_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
  app_dir.push("noven");
  std::fs::create_dir_all(&app_dir).ok();
  ```
- File locks, temporary files, and local SQLite databases must always resolve relative to this directory.
