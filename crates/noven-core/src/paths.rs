use std::path::PathBuf;

pub fn get_noven_dirs() -> Vec<PathBuf> {
    let mut dirs_list = Vec::new();

    // 1. Environment variable NOVEN_HOME
    if let Ok(nh) = std::env::var("NOVEN_HOME") {
        let trimmed = nh.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            if !dirs_list.contains(&p) {
                dirs_list.push(p);
            }
        }
    }

    // 2. ~/.noven (Unix / Git Bash / WSL / AGENTS.md standard)
    if let Some(home) = dirs::home_dir() {
        let p = home.join(".noven");
        if !dirs_list.contains(&p) {
            dirs_list.push(p);
        }
    }

    // 3. %APPDATA%/noven (Windows standard)
    if let Some(data) = dirs::data_dir() {
        let p = data.join("noven");
        if !dirs_list.contains(&p) {
            dirs_list.push(p);
        }
    }

    dirs_list
}

pub fn get_locks_dirs() -> Vec<PathBuf> {
    if let Ok(locks_dir) = std::env::var("NOVEN_LOCKS_DIR") {
        let trimmed = locks_dir.trim();
        if !trimmed.is_empty() {
            return vec![PathBuf::from(trimmed)];
        }
    }

    get_noven_dirs()
        .into_iter()
        .map(|d| d.join("locks"))
        .collect()
}

pub fn primary_noven_dir() -> PathBuf {
    if let Ok(nh) = std::env::var("NOVEN_HOME") {
        let trimmed = nh.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    if let Some(data) = dirs::data_dir() {
        return data.join("noven");
    }

    if let Some(home) = dirs::home_dir() {
        return home.join(".noven");
    }

    PathBuf::from(".noven")
}
