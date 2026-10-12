use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

pub fn get_or_create_api_token() -> String {
    let mut path = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    path.push("noven");
    fs::create_dir_all(&path).ok();
    path.push(".api_token");

    if let Ok(token) = fs::read_to_string(&path) {
        let trimmed = token.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }

    let new_token = format!("noven_{}", Uuid::new_v4().simple());
    fs::write(&path, &new_token).ok();
    new_token
}

pub fn save_api_port(port: u16) {
    let mut path = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    path.push("noven");
    fs::create_dir_all(&path).ok();
    path.push(".api_port");
    fs::write(&path, port.to_string()).ok();
}
