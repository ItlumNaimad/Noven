use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub fn get_noven_dirs() -> Vec<PathBuf> {
    let mut dirs_list = Vec::new();

    // 1. Zmienna środowiskowa NOVEN_HOME
    if let Ok(nh) = std::env::var("NOVEN_HOME") {
        let p = PathBuf::from(nh);
        if !dirs_list.contains(&p) {
            dirs_list.push(p);
        }
    }

    // 2. ~/.noven (Unix / Git Bash / WSL / standard AGENTS.md)
    if let Some(home) = dirs::home_dir() {
        let p = home.join(".noven");
        if !dirs_list.contains(&p) {
            dirs_list.push(p);
        }
    }

    // 3. %APPDATA%/noven (Windows Standard)
    if let Some(data) = dirs::data_dir() {
        let p = data.join("noven");
        if !dirs_list.contains(&p) {
            dirs_list.push(p);
        }
    }

    dirs_list
}

pub fn get_or_create_api_token() -> String {
    let dirs = get_noven_dirs();

    // Szukamy istniejącego tokenu w którejkolwiek lokalizacji
    for dir in &dirs {
        let token_path = dir.join(".api_token");
        if let Ok(token) = fs::read_to_string(&token_path) {
            let trimmed = token.trim();
            if !trimmed.is_empty() {
                // Upewnijmy się, że pozostałe katalogi też mają kopię
                for target_dir in &dirs {
                    fs::create_dir_all(target_dir).ok();
                    let target_path = target_dir.join(".api_token");
                    if !target_path.exists() {
                        fs::write(&target_path, trimmed).ok();
                    }
                }
                return trimmed.to_string();
            }
        }
    }

    // Generujemy nowy token
    let new_token = format!("noven_{}", Uuid::new_v4().simple());
    for dir in &dirs {
        fs::create_dir_all(dir).ok();
        let path = dir.join(".api_token");
        fs::write(&path, &new_token).ok();
    }

    new_token
}

pub fn save_api_port(port: u16) {
    let dirs = get_noven_dirs();
    for dir in &dirs {
        fs::create_dir_all(dir).ok();
        let path = dir.join(".api_port");
        fs::write(&path, port.to_string()).ok();
    }
}

pub fn save_api_heartbeat() {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let dirs = get_noven_dirs();
    for dir in &dirs {
        fs::create_dir_all(dir).ok();
        let path = dir.join(".api_heartbeat");
        fs::write(&path, now.to_string()).ok();
    }
}

pub fn start_heartbeat_loop() {
    save_api_heartbeat();

    tokio::spawn(async move {
        let mut interval = tokio::time::interval(tokio::time::Duration::from_secs(15));
        loop {
            interval.tick().await;
            save_api_heartbeat();
        }
    });
}
