use super::connection::Database;
use crate::nvt_parser::lexer::Lexer;
use crate::nvt_parser::tokens::Token;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub note_id: String,
    pub note_title: String,
    pub heading_level: u8,
    pub project_id: String,
    pub project_name: String,
    pub color: String,
    pub last_modified: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub edge_type: String, // "point" | "embed" | "reference" | "heading_child"
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

struct NoteRow {
    id: String,
    project_id: String,
    title: String,
    content: String,
    updated_at: String,
    project_name: String,
    project_color: String,
}

pub fn get_project_graph(db: &Database, project_id: &str) -> Result<GraphData, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT n.id, n.project_id, n.title, n.content, n.updated_at, p.name, p.color
        FROM notes n
        JOIN projects p ON n.project_id = p.id
        WHERE n.project_id = ?1
        ORDER BY n.title ASC
    ")?;

    let iter = stmt.query_map(params![project_id], |row| {
        Ok(NoteRow {
            id: row.get(0)?,
            project_id: row.get(1)?,
            title: row.get(2)?,
            content: row.get(3)?,
            updated_at: row.get(4)?,
            project_name: row.get(5)?,
            project_color: row.get(6)?,
        })
    })?;

    let mut notes = Vec::new();
    for n in iter {
        notes.push(n?);
    }

    // Odczytaj utrwalone w SQLite relacje note_links
    let mut link_stmt = conn.prepare("
        SELECT nl.from_note_id, nl.to_note_id
        FROM note_links nl
        JOIN notes n ON nl.from_note_id = n.id
        WHERE n.project_id = ?1
    ")?;
    let link_iter = link_stmt.query_map(params![project_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut persistent_links = Vec::new();
    for l in link_iter {
        persistent_links.push(l?);
    }

    Ok(build_graph_from_notes(notes, persistent_links))
}

pub fn get_global_graph(db: &Database) -> Result<GraphData, rusqlite::Error> {
    let conn = db.writer.lock().unwrap();
    let mut stmt = conn.prepare("
        SELECT n.id, n.project_id, n.title, n.content, n.updated_at, p.name, p.color
        FROM notes n
        JOIN projects p ON n.project_id = p.id
        ORDER BY p.name ASC, n.title ASC
    ")?;

    let iter = stmt.query_map([], |row| {
        Ok(NoteRow {
            id: row.get(0)?,
            project_id: row.get(1)?,
            title: row.get(2)?,
            content: row.get(3)?,
            updated_at: row.get(4)?,
            project_name: row.get(5)?,
            project_color: row.get(6)?,
        })
    })?;

    let mut notes = Vec::new();
    for n in iter {
        notes.push(n?);
    }

    let mut link_stmt = conn.prepare("
        SELECT from_note_id, to_note_id
        FROM note_links
    ")?;
    let link_iter = link_stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut persistent_links = Vec::new();
    for l in link_iter {
        persistent_links.push(l?);
    }

    Ok(build_graph_from_notes(notes, persistent_links))
}

fn slugify(text: &str) -> String {
    let mut slug = String::new();
    for c in text.chars() {
        if c.is_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
        } else if c == ' ' || c == '-' || c == '_' {
            if !slug.ends_with('-') && !slug.is_empty() {
                slug.push('-');
            }
        }
    }
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty() {
        "section".to_string()
    } else {
        trimmed.to_string()
    }
}

fn build_graph_from_notes(notes: Vec<NoteRow>, persistent_links: Vec<(String, String)>) -> GraphData {
    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    // Mapowanie slug/id/tytułu notatek i nagłówków na node_id
    let mut slug_to_node_id: HashMap<String, String> = HashMap::new();
    let mut unresolved_edges: Vec<(String, String, String)> = Vec::new(); // (source, target_slug, edge_type)

    for note in &notes {
        let root_node_id = format!("{}::root", note.id);
        slug_to_node_id.insert(slugify(&note.title), root_node_id.clone());
        slug_to_node_id.insert(note.id.clone(), root_node_id.clone());
        slug_to_node_id.insert(note.title.to_lowercase(), root_node_id.clone());
        slug_to_node_id.insert(note.title.clone(), root_node_id.clone());

        nodes.push(GraphNode {
            id: root_node_id.clone(),
            label: note.title.clone(),
            note_id: note.id.clone(),
            note_title: note.title.clone(),
            heading_level: 0,
            project_id: note.project_id.clone(),
            project_name: note.project_name.clone(),
            color: note.project_color.clone(),
            last_modified: note.updated_at.clone(),
        });

        // Parsowanie nagłówków i połączeń
        let mut lexer = Lexer::new(&note.content);
        let tokens = lexer.tokenize();

        let mut heading_stack: Vec<(u8, String)> = Vec::new(); // (level, node_id)
        let mut current_context_node_id = root_node_id.clone();

        for token in tokens {
            match token {
                Token::Heading(level, title, custom_id) => {
                    let slug = custom_id.unwrap_or_else(|| slugify(&title));
                    let heading_node_id = format!("{}::{}", note.id, slug);

                    slug_to_node_id.insert(slug.clone(), heading_node_id.clone());
                    slug_to_node_id.insert(title.clone(), heading_node_id.clone());
                    slug_to_node_id.insert(title.to_lowercase(), heading_node_id.clone());
                    slug_to_node_id.insert(slugify(&title), heading_node_id.clone());
                    slug_to_node_id.insert(format!("{}#{}", slugify(&note.title), slug), heading_node_id.clone());
                    slug_to_node_id.insert(format!("{}#{}", note.title.to_lowercase(), slug), heading_node_id.clone());
                    slug_to_node_id.insert(format!("{}#{}", note.id, slug), heading_node_id.clone());
                    slug_to_node_id.insert(format!("{}#{}", slugify(&note.title), slugify(&title)), heading_node_id.clone());
                    slug_to_node_id.insert(format!("{}#{}", note.title.to_lowercase(), title.to_lowercase()), heading_node_id.clone());

                    nodes.push(GraphNode {
                        id: heading_node_id.clone(),
                        label: title.clone(),
                        note_id: note.id.clone(),
                        note_title: note.title.clone(),
                        heading_level: level,
                        project_id: note.project_id.clone(),
                        project_name: note.project_name.clone(),
                        color: note.project_color.clone(),
                        last_modified: note.updated_at.clone(),
                    });

                    // Połączenie hierarchiczne (heading_child)
                    while let Some((parent_lvl, _)) = heading_stack.last() {
                        if *parent_lvl >= level {
                            heading_stack.pop();
                        } else {
                            break;
                        }
                    }

                    let parent_id = if let Some((_, parent_id)) = heading_stack.last() {
                        parent_id.clone()
                    } else {
                        root_node_id.clone()
                    };

                    edges.push(GraphEdge {
                        source: parent_id,
                        target: heading_node_id.clone(),
                        edge_type: "heading_child".to_string(),
                    });

                    heading_stack.push((level, heading_node_id.clone()));
                    current_context_node_id = heading_node_id;
                }
                Token::PointLink(slug) => {
                    unresolved_edges.push((
                        current_context_node_id.clone(),
                        slug,
                        "point".to_string(),
                    ));
                }
                _ => {}
            }
        }
    }

    // Rozwiązanie krawędzi p{} oraz [[...]] (PointLinks)
    for (source, raw_target, edge_type) in unresolved_edges {
        let target_no_alias = if let Some((t, _)) = raw_target.split_once('|') {
            t.trim()
        } else {
            raw_target.trim()
        };

        let found_target_id = slug_to_node_id.get(target_no_alias)
            .or_else(|| slug_to_node_id.get(&target_no_alias.to_lowercase()))
            .or_else(|| slug_to_node_id.get(&slugify(target_no_alias)))
            .or_else(|| {
                if let Some((n, h)) = target_no_alias.split_once('#') {
                    let n_trim = n.trim();
                    let h_trim = h.trim();
                    if n_trim.is_empty() {
                        slug_to_node_id.get(h_trim)
                            .or_else(|| slug_to_node_id.get(&h_trim.to_lowercase()))
                            .or_else(|| slug_to_node_id.get(&slugify(h_trim)))
                    } else {
                        let combined_slug = format!("{}#{}", slugify(n_trim), slugify(h_trim));
                        slug_to_node_id.get(&combined_slug)
                            .or_else(|| slug_to_node_id.get(&format!("{}#{}", n_trim.to_lowercase(), h_trim.to_lowercase())))
                            .or_else(|| slug_to_node_id.get(&slugify(n_trim)))
                    }
                } else {
                    None
                }
            });

        if let Some(target_id) = found_target_id {
            if source != *target_id {
                if !edges.iter().any(|e| e.source == source && e.target == *target_id) {
                    edges.push(GraphEdge {
                        source,
                        target: target_id.clone(),
                        edge_type,
                    });
                }
            }
        }
    }

    // Upewnij się, że trwałe powiązania z tabeli `note_links` również tworzą krawędzie
    for (from_note_id, to_note_id) in persistent_links {
        let source_root = format!("{}::root", from_note_id);
        let target_root = format!("{}::root", to_note_id);
        if source_root != target_root {
            // Sprawdź czy krawędź między tymi notatkami już istnieje
            let already_linked = edges.iter().any(|e| {
                e.source.starts_with(&from_note_id) && e.target.starts_with(&to_note_id)
            });
            if !already_linked {
                edges.push(GraphEdge {
                    source: source_root,
                    target: target_root,
                    edge_type: "point".to_string(),
                });
            }
        }
    }

    GraphData { nodes, edges }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::Project;
    use crate::db::notes;
    use crate::db::projects;

    #[test]
    fn test_graph_extraction() {
        let db = Database::new_in_memory().unwrap();
        let proj = Project {
            id: "proj-graph-1".to_string(),
            name: "Graf Projekt".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: false,
            created_at: "2026-09-01T00:00:00Z".to_string(),
            updated_at: "2026-09-01T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
        };
        projects::create_project(&db, proj).unwrap();

        {
            let conn = db.writer.lock().unwrap();
            let _note1 = notes::create_note(
                &conn,
                "proj-graph-1",
                "Architektura",
                "# Wstęp @id{wstep}\nTreść wstępu.\n## Moduł Backend @id{backend}\nSzczegóły back-endu.\nLink do bazy: p{baza-danych}",
            ).unwrap();

            let _note2 = notes::create_note(
                &conn,
                "proj-graph-1",
                "Baza Danych",
                "# Baza Danych @id{baza-danych}\nSQLite w trybie single-writer.\nLink powrotny: p{wstep}",
            ).unwrap();
        }

        let graph = get_project_graph(&db, "proj-graph-1").unwrap();

        // 2 notatki (root) + 3 nagłówki = 5 węzłów
        assert_eq!(graph.nodes.len(), 5);

        // Krawędzie hierarchiczne + 2 krawędzie point
        let point_edges: Vec<_> = graph.edges.iter().filter(|e| e.edge_type == "point").collect();
        assert_eq!(point_edges.len(), 2);

        let heading_edges: Vec<_> = graph.edges.iter().filter(|e| e.edge_type == "heading_child").collect();
        assert_eq!(heading_edges.len(), 3);
    }

    #[test]
    fn test_wikilink_and_note_links_persistence() {
        let db = Database::new_in_memory().unwrap();
        let proj = Project {
            id: "proj-wiki-1".to_string(),
            name: "Projekt Wikilinks".to_string(),
            short_desc: "".to_string(),
            icon_path: None,
            color: "#6366f1".to_string(),
            detailed_doc: None,
            has_sprints: false,
            created_at: "2026-09-01T00:00:00Z".to_string(),
            updated_at: "2026-09-01T00:00:00Z".to_string(),
            last_opened_at: None,
            sort_order: 0,
            is_archived: false,
            cover_image: None,
            project_dir: None,
        };
        projects::create_project(&db, proj).unwrap();

        let (note1_id, note2_id) = {
            let conn = db.writer.lock().unwrap();
            let note2 = notes::create_note(
                &conn,
                "proj-wiki-1",
                "Backend DB",
                "# Backend DB\nOpis bazy danych.",
            ).unwrap();

            let note1 = notes::create_note(
                &conn,
                "proj-wiki-1",
                "Architektura",
                "# Architektura\nDokumentacja: [[Backend DB|Baza Danych]]",
            ).unwrap();

            (note1.id, note2.id)
        };

        // Sprawdź czy relacja trafiła do tabeli SQLite `note_links`
        {
            let conn = db.writer.lock().unwrap();
            let count: i64 = conn.query_row(
                "SELECT COUNT(*) FROM note_links WHERE from_note_id = ?1 AND to_note_id = ?2",
                params![note1_id, note2_id],
                |r| r.get(0),
            ).unwrap();
            assert_eq!(count, 1);
        }

        let graph = get_project_graph(&db, "proj-wiki-1").unwrap();
        let point_edge = graph.edges.iter().find(|e| {
            e.edge_type == "point" && e.source.starts_with(&note1_id) && e.target.starts_with(&note2_id)
        });
        assert!(point_edge.is_some(), "Krawędź wikilink point powinna łączyć notatkę 1 z notatką 2");
    }
}
