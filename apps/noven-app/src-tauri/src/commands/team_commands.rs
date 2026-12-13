use crate::db::connection::Database;
use crate::db::models::TeamMember;
use crate::db::team;
use tauri::State;

#[tauri::command]
pub fn list_team_members(db: State<'_, Database>) -> Result<Vec<TeamMember>, String> {
    team::list_team_members(&db).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_team_member(
    db: State<'_, Database>,
    name: String,
    role: String,
    email: Option<String>,
    avatar_color: String,
    avatar_url: Option<String>,
) -> Result<TeamMember, String> {
    let member = TeamMember {
        id: crate::utils::id::generate_uuid(),
        name,
        role,
        email,
        avatar_color,
        avatar_url,
        created_at: chrono::Utc::now().to_rfc3339(),
    };
    team::create_team_member(&db, member).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_team_member(
    db: State<'_, Database>,
    id: String,
    name: String,
    role: String,
    email: Option<String>,
    avatar_color: String,
    avatar_url: Option<String>,
) -> Result<(), String> {
    let member = TeamMember {
        id,
        name,
        role,
        email,
        avatar_color,
        avatar_url,
        created_at: String::new(),
    };
    team::update_team_member(&db, member).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_team_member(db: State<'_, Database>, id: String) -> Result<(), String> {
    team::delete_team_member(&db, &id).map_err(|e| e.to_string())
}
