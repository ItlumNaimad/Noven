use super::connection::Database;
use super::models::TeamMember;
use rusqlite::params;

pub fn list_team_members(db: &Database) -> Result<Vec<TeamMember>, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare(
        "SELECT id, name, role, email, avatar_color, avatar_url, created_at 
         FROM team_members ORDER BY name ASC"
    )?;

    let iter = stmt.query_map([], |row| {
        Ok(TeamMember {
            id: row.get(0)?,
            name: row.get(1)?,
            role: row.get(2)?,
            email: row.get(3)?,
            avatar_color: row.get::<_, Option<String>>(4)?.unwrap_or_else(|| "#6366f1".to_string()),
            avatar_url: row.get(5)?,
            created_at: row.get(6)?,
        })
    })?;

    let mut members = Vec::new();
    for m in iter {
        members.push(m?);
    }
    Ok(members)
}

pub fn create_team_member(db: &Database, mut member: TeamMember) -> Result<TeamMember, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    if member.id.is_empty() {
        member.id = crate::utils::id::generate_uuid();
    }
    if member.created_at.is_empty() {
        member.created_at = chrono::Utc::now().to_rfc3339();
    }

    conn.execute(
        "INSERT INTO team_members (id, name, role, email, avatar_color, avatar_url, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            member.id,
            member.name,
            member.role,
            member.email,
            member.avatar_color,
            member.avatar_url,
            member.created_at
        ],
    )?;

    Ok(member)
}

pub fn update_team_member(db: &Database, member: TeamMember) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute(
        "UPDATE team_members SET name = ?1, role = ?2, email = ?3, avatar_color = ?4, avatar_url = ?5
         WHERE id = ?6",
        params![
            member.name,
            member.role,
            member.email,
            member.avatar_color,
            member.avatar_url,
            member.id
        ],
    )?;
    Ok(())
}

pub fn delete_team_member(db: &Database, id: &str) -> Result<(), rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    conn.execute("UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?1", [id])?;
    conn.execute("DELETE FROM team_members WHERE id = ?1", [id])?;
    Ok(())
}
