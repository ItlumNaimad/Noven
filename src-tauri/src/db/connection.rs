use rusqlite::Connection;
use std::sync::Mutex;
use std::path::PathBuf;

pub struct Database {
    pub writer: Mutex<Connection>,
}

impl Database {
    pub fn new() -> Result<Self, rusqlite::Error> {
        let mut data_dir = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
        data_dir.push("noven");
        std::fs::create_dir_all(&data_dir).ok();
        
        data_dir.push("data.db");
        
        let conn = Connection::open(&data_dir)?;
        
        // Optimizations
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )?;
        
        super::migrations::run_migrations(&conn)?;

        Ok(Self {
            writer: Mutex::new(conn),
        })
    }
}
