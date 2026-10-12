use tauri::{AppHandle, Manager};

#[tauri::command]
pub fn open_timer_window(app: AppHandle, timer_type: String, sprint_id: Option<String>) -> Result<(), String> {
    let label = format!("timer-{}", timer_type);
    if let Some(win) = app.get_webview_window(&label) {
        if let Some(sprint_id_val) = sprint_id {
            let script = format!("window.__NOVEN_SPRINT_ID__ = '{}';", sprint_id_val);
            let _ = win.eval(&script);
        }
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    Ok(())
}

#[tauri::command]
pub fn close_timer_window(app: AppHandle, timer_type: String) -> Result<(), String> {
    let label = format!("timer-{}", timer_type);
    if let Some(win) = app.get_webview_window(&label) {
        let _ = win.hide();
    }
    Ok(())
}



