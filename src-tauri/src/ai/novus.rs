use crate::ai::client::LlmMessage;
use crate::db::calendar;
use crate::db::connection::Database;
use crate::db::models::{CalendarEvent, Priority, Sprint, Task};
use crate::settings;
use chrono::{Duration, Local};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
pub struct NovusContextStats {
    pub projects_count: usize,
    pub open_tasks_count: usize,
    pub overdue_tasks_count: usize,
    pub today_tasks_count: usize,
    pub upcoming_events_count: usize,
    pub notes_count: usize,
    pub active_sprint_name: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct NovusResponse {
    pub message: String,
    pub identified_problems: Vec<String>,
    pub related_notes: Vec<NovusRelatedNote>,
    pub related_tasks: Vec<NovusRelatedTask>,
    pub suggested_tasks: Vec<NovusSuggestedTask>,
    #[serde(default)]
    pub conversation_id: Option<String>,
    #[serde(default)]
    pub model_used: Option<String>,
    #[serde(default)]
    pub llm_error: Option<String>,
    #[serde(default)]
    pub context_stats: Option<NovusContextStats>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct NovusSuggestedTask {
    pub title: String,
    pub description: String,
    pub priority: String,
    pub estimated_hours: Option<f64>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct NovusRelatedNote {
    pub id: String,
    pub title: String,
    pub project_name: String,
    pub snippet: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct NovusRelatedTask {
    pub id: String,
    pub short_id: String,
    pub title: String,
    pub project_name: String,
    pub priority: String,
    pub is_completed: bool,
}

#[derive(Debug, Clone)]
pub struct ProjectDigest {
    pub id: String,
    pub name: String,
    pub short_desc: String,
    pub target_date: Option<String>,
    pub has_sprints: bool,
}

#[derive(Debug, Clone)]
pub struct ColumnDigest {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub is_done: bool,
    pub wip_limit: i32,
}

/// Bezpieczne obcinanie tekstu do `max_chars` znaków Unicode bez ryzyka paniki na granicach bajtów UTF-8.
pub fn safe_snippet(s: &str, max_chars: usize) -> String {
    match s.char_indices().nth(max_chars) {
        Some((idx, _)) => format!("{}...", &s[..idx]),
        None => s.to_string(),
    }
}

/// Wyciąga fragment tekstu wycentrowany wokół pierwszego pasującego tokena zapytania, bezpiecznie na granicach UTF-8.
pub fn extract_relevant_excerpt(content: &str, tokens: &[String], max_chars: usize) -> String {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() <= max_chars {
        return trimmed.to_string();
    }

    if !tokens.is_empty() {
        let lower_chars: Vec<(usize, String)> = trimmed
            .char_indices()
            .enumerate()
            .map(|(ci, (bi, _))| (ci, trimmed[bi..].to_lowercase()))
            .collect();
        // Szukamy pierwszego wystąpienia tokena bezpośrednio w tekście UTF-8
        let lower_full = trimmed.to_lowercase();
        let mut best_char_pos: Option<usize> = None;
        for tok in tokens {
            if let Some(byte_idx) = lower_full.find(tok.as_str()) {
                let char_pos = trimmed[..byte_idx].chars().count();
                best_char_pos = Some(match best_char_pos {
                    Some(prev) => prev.min(char_pos),
                    None => char_pos,
                });
            }
        }
        let _ = lower_chars;
        if let Some(pos) = best_char_pos {
            let lead = max_chars / 4;
            let start = pos.saturating_sub(lead);
            let end = (start + max_chars).min(chars.len());
            let mut slice: String = chars[start..end].iter().collect();
            if start > 0 {
                slice = format!("...{slice}");
            }
            if end < chars.len() {
                slice.push_str("...");
            }
            return slice;
        }
    }

    safe_snippet(trimmed, max_chars)
}

pub fn normalize_spectrum_mode<'a>(explicit: Option<&'a str>, query: &str) -> &'a str {
    if let Some(m) = explicit {
        let low = m.trim().to_lowercase();
        match low.as_str() {
            "pryzmat" => return "pryzmat",
            "atomy" => return "atomy",
            "iskra" => return "iskra",
            "krystalizacja" => return "krystalizacja",
            "katalizator" => return "katalizator",
            _ => {}
        }
    }
    let q_low = query.to_lowercase();
    if q_low.contains("[spektrum pryzmat]") {
        "pryzmat"
    } else if q_low.contains("[spektrum atomy]") {
        "atomy"
    } else if q_low.contains("[spektrum iskra]") {
        "iskra"
    } else if q_low.contains("[spektrum krystalizacja]") {
        "krystalizacja"
    } else if q_low.contains("[spektrum katalizator]") {
        "katalizator"
    } else {
        "all"
    }
}

pub fn clean_user_query(query: &str) -> String {
    let trimmed = query.trim();
    if trimmed.starts_with("[Spektrum ") {
        if let Some(idx) = trimmed.find(']') {
            let rest = trimmed[idx + 1..].trim();
            if !rest.is_empty() {
                return rest.to_string();
            }
        }
    }
    trimmed.to_string()
}

pub fn build_system_prompt(spectrum_mode: &str) -> String {
    let focus_instruction = match spectrum_mode {
        "pryzmat" => "AKTYWNY TRYB — PRYZMAT (Analityka i Ryzyka): Skup się na wykrytych blokerach, zadaniach po terminie, wąskich gardłach w kolumnach WIP oraz metrykach realizacji.",
        "atomy" => "AKTYWNY TRYB — ATOMY (Kanban i Zadania): Skup się na konkretnych wykonalnych zadaniach, odblokowaniu blokerów oraz powiązaniach z istniejącymi notatkami.",
        "iskra" => "AKTYWNY TRYB — ISKRA (Sprint i Kalendarz): Skup się na bieżącym sprincie, zadaniach na dziś/ten tydzień, wydarzeniach w kalendarzu oraz ochronie czasu skupienia.",
        "krystalizacja" => "AKTYWNY TRYB — KRYSTALIZACJA (Dokumentacja .nvt): Sformułuj odpowiedź jako uporządkowany, estetyczny dokument w poprawnej składni NovumText (.nvt), gotowy do zapisu jednym kliknięciem jako notatka.",
        "katalizator" => "AKTYWNY TRYB — KATALIZATOR (Start i Analiza): Rozbij złożony problem lub dokument wejściowy na przejrzyste moduły, kamienie milowe i pierwsze zadania startowe.",
        _ => "TRYB OGÓLNY: Odpowiadaj zwięźle i trafnie na dokładnie zadane pytanie użytkownika.",
    };

    format!(
        "Jesteś Novus — praktycznym asystentem zarządzania projektami i bazy wiedzy w aplikacji Noven.\n\
\n\
ZASADY ODPOWIEDZI (KLUCZOWE):\n\
1. Pisz po polsku, konkretnie, po ludzku i na temat (unikaj zbędnego lania wody).\n\
2. Opieraj się WYŁĄCZNIE na faktach z sekcji KONTEKST BAZY DANYCH oraz wcześniejszej rozmowy. NIGDY nie zmyślaj zadań, ID (#xxxx), wydarzeń ani notatek, których nie ma w kontekście. Jeśli czegoś brakuje, napisz wprost.\n\
3. Przy odwołaniu do zadania z kontekstu podaj jego skrócony ID (np. #8b35), a przy wydarzeniu kalendarza użyj @event{{short_id}}.\n\
\n\
{focus_instruction}\n\
\n\
POPRAWNA SKŁADNIA NOVUMTEXT (.nvt) — używaj jej zamiast Markdown przy formatowaniu notatek i bloków:\n\
- Dyrektywa bazy czcionki (opcjonalnie na górze): font_base{{15}} (NIE renderuje tekstu dosłownie!).
- Styl tekstu: *{{pogrubienie}}, _{{kursywa}}, __{{podkreślenie}}, ~{{przekreślenie}} — ZAMYKAJ TYLKO NAWIAS `}}` (NIE pisz `*{{tekst}}*` ani `**gwiazdek**`!).\n\
- Bloki: note{{ treść }}, tip{{ treść }}, warn{{ treść }}, error{{ treść }} (NIE istnieje @callout{{}}!).\n\
- Tabele i diagramy: table{{border=1}} z wierszami [! Kolumna !] i [ Dane ], oraz mermaid{{s}} ... mermaid{{e}}.\n\
- Wiązania z bazą: +[] Nazwa zadania @task{{priority=high, column=\"To Do\"}} | @event{{short_id}} | calendar{{days=7, project=current}} | p{{Tytuł Notatki}} | burndown{{sprint=current}}.\n\
\n\
JEŚLI PROPONUJESZ NOWE ZADANIA DO WDROŻENIA: na końcu odpowiedzi dodaj sekcję 'Proponowane zadania:' z punktami '- Czasownik_w_trybie_rozkazującym ...' (np. '- Zaimplementuj ...', '- Popraw ...')."
    )
}

pub struct NovusPromptInput<'a> {
    pub today: &'a str,
    pub target_project_id: Option<&'a str>,
    pub projects: &'a [ProjectDigest],
    pub columns: &'a [ColumnDigest],
    pub sprints: &'a [Sprint],
    pub tasks: &'a [Task],
    pub events: &'a [CalendarEvent],
    pub note_titles: &'a [(String, String)],
    pub related_notes: &'a [NovusRelatedNote],
    pub identified_problems: &'a [String],
    pub stats: &'a NovusContextStats,
    pub user_query: &'a str,
}

pub fn build_context_user_prompt(input: &NovusPromptInput<'_>) -> String {
    let proj_name_map: HashMap<&str, &str> = input
        .projects
        .iter()
        .map(|p| (p.id.as_str(), p.name.as_str()))
        .collect();
    let col_map: HashMap<&str, &ColumnDigest> =
        input.columns.iter().map(|c| (c.id.as_str(), c)).collect();

    let scope_label = match input.target_project_id {
        Some(pid) => proj_name_map.get(pid).copied().unwrap_or("Wybrany projekt"),
        None => "Wszystkie aktywne projekty",
    };

    let mut ctx = format!(
        "=== KONTEKST BAZY DANYCH NOVEN ===\n\
Dzisiejsza data: {}\n\
Zakres analizy: {}\n\
Podsumowanie: {} projektów | {} otwartych zadań ({} po terminie, {} na dziś) | {} wydarzeń (dziś..+14 dni) | {} notatek\n",
        input.today,
        scope_label,
        input.stats.projects_count,
        input.stats.open_tasks_count,
        input.stats.overdue_tasks_count,
        input.stats.today_tasks_count,
        input.stats.upcoming_events_count,
        input.stats.notes_count
    );

    // 1. Projekty
    if !input.projects.is_empty() {
        ctx.push_str("\n[PROJEKTY]\n");
        for p in input.projects.iter().take(10) {
            if input.target_project_id.is_some() && input.target_project_id != Some(p.id.as_str()) {
                continue;
            }
            let target = p
                .target_date
                .as_deref()
                .filter(|d| !d.is_empty())
                .map(|d| format!(", cel projektu: {d}"))
                .unwrap_or_default();
            let desc = if p.short_desc.trim().is_empty() {
                String::new()
            } else {
                format!(" — {}", safe_snippet(p.short_desc.trim(), 90))
            };
            ctx.push_str(&format!("- {}{}{}\n", p.name, target, desc));
        }
    }

    // 2. Kolumny Kanban i obciążenie
    let relevant_cols: Vec<&ColumnDigest> = input
        .columns
        .iter()
        .filter(|c| input.target_project_id.map_or(true, |pid| c.project_id == pid))
        .collect();
    if !relevant_cols.is_empty() {
        ctx.push_str("\n[KOLUMNY KANBAN]\n");
        for col in relevant_cols.iter().take(12) {
            let count = input
                .tasks
                .iter()
                .filter(|t| t.column_id == col.id)
                .count();
            let proj_prefix = if input.target_project_id.is_none() {
                format!("[{}] ", proj_name_map.get(col.project_id.as_str()).unwrap_or(&"Projekt"))
            } else {
                String::new()
            };
            let wip = if col.wip_limit > 0 {
                format!(" (WIP limit: {})", col.wip_limit)
            } else {
                String::new()
            };
            let done_tag = if col.is_done { " [Ukończone]" } else { "" };
            ctx.push_str(&format!("- {proj_prefix}{}: {count} zadań{wip}{done_tag}\n", col.name));
        }
    }

    // 3. Aktywne Sprinty (Iskra)
    let active_sprints: Vec<&Sprint> = input
        .sprints
        .iter()
        .filter(|s| s.is_active && input.target_project_id.map_or(true, |pid| s.project_id == pid))
        .collect();
    if !active_sprints.is_empty() {
        ctx.push_str("\n[AKTYWNE SPRINTY / ISKRY]\n");
        for s in active_sprints.iter().take(4) {
            let sprint_tasks: Vec<&Task> = input
                .tasks
                .iter()
                .filter(|t| t.sprint_id.as_deref() == Some(s.id.as_str()))
                .collect();
            let done_cnt = sprint_tasks.iter().filter(|t| t.completed_at.is_some()).count();
            let pname = proj_name_map.get(s.project_id.as_str()).unwrap_or(&"Projekt");
            let goal = if s.goal.trim().is_empty() {
                String::new()
            } else {
                format!(" | Cel: {}", safe_snippet(s.goal.trim(), 100))
            };
            ctx.push_str(&format!(
                "- [{pname}] {} ({} .. {}, postęp: {}/{} zadań){goal}\n",
                s.name,
                &s.start_date.chars().take(10).collect::<String>(),
                &s.end_date.chars().take(10).collect::<String>(),
                done_cnt,
                sprint_tasks.len()
            ));
        }
    }

    // 4. Blokery / zagrożenia
    if !input.identified_problems.is_empty() {
        ctx.push_str("\n[WYKRYTE BLOKERY I OPÓŹNIENIA]\n");
        for p in input.identified_problems.iter().take(8) {
            ctx.push_str(&format!("- {p}\n"));
        }
    }

    // 5. Najważniejsze otwarte zadania (sortowane po ważności: po terminie, na dziś, krytyczne/wysokie, reszta)
    let mut open_tasks: Vec<&Task> = input
        .tasks
        .iter()
        .filter(|t| {
            t.completed_at.is_none()
                && input
                    .target_project_id
                    .map_or(true, |pid| t.project_id == pid)
        })
        .collect();

    open_tasks.sort_by_key(|t| {
        let overdue = t
            .due_date
            .as_deref()
            .and_then(|d| d.get(..10))
            .is_some_and(|d| d < input.today);
        let is_today = t
            .due_date
            .as_deref()
            .and_then(|d| d.get(..10))
            == Some(input.today)
            || t.scheduled_date.as_deref().and_then(|d| d.get(..10)) == Some(input.today);
        let prio_rank = match t.priority {
            Priority::Critical => 0,
            Priority::High => 1,
            Priority::Medium => 2,
            Priority::Low => 3,
            Priority::None => 4,
        };
        (!overdue, !is_today, prio_rank)
    });

    if !open_tasks.is_empty() {
        ctx.push_str("\n[OTWARTE ZADANIA (NAJWAŻNIEJSZE)]\n");
        for t in open_tasks.iter().take(18) {
            let sid = t
                .short_id
                .clone()
                .unwrap_or_else(|| t.id.chars().take(4).collect());
            let col_name = col_map
                .get(t.column_id.as_str())
                .map(|c| c.name.as_str())
                .unwrap_or("?");
            let proj_tag = if input.target_project_id.is_none() {
                format!("{} / ", proj_name_map.get(t.project_id.as_str()).unwrap_or(&"?"))
            } else {
                String::new()
            };
            let due_tag = t
                .due_date
                .as_deref()
                .and_then(|d| d.get(..10))
                .map(|d| format!(", termin: {d}"))
                .unwrap_or_default();
            let sched_tag = t
                .scheduled_date
                .as_deref()
                .and_then(|d| d.get(..10))
                .map(|d| format!(", plan: {d}"))
                .unwrap_or_default();
            ctx.push_str(&format!(
                "- #{sid} [{proj_tag}{col_name}, prio: {}{}{}] {}\n",
                t.priority.as_str(),
                due_tag,
                sched_tag,
                t.title
            ));
        }
    }

    // 6. Kalendarz wydarzeń (dziś + najbliższe 14 dni)
    if !input.events.is_empty() {
        ctx.push_str("\n[KALENDARZ (DZIŚ I NAJBLIŻSZE 14 DNI)]\n");
        for ev in input.events.iter().take(12) {
            let sid = ev
                .short_id
                .clone()
                .unwrap_or_else(|| ev.id.chars().take(4).collect());
            let start = ev.event_date.replace('T', " ");
            let end = ev
                .end_date
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .map(|s| format!(" -> {}", s.replace('T', " ")))
                .unwrap_or_default();
            let loc = if ev.location.trim().is_empty() {
                String::new()
            } else {
                format!(" | Miejsce: {}", ev.location.trim())
            };
            let proj = ev
                .project_id
                .as_deref()
                .and_then(|pid| proj_name_map.get(pid).copied())
                .unwrap_or("Osobiste");
            let time_note = if ev.all_day { " [cały dzień]" } else { "" };
            ctx.push_str(&format!(
                "- @event{{{sid}}} [{proj} | {}{}{}]{}: {}{}\n",
                start,
                end,
                if calendar::event_covers_date(ev, input.today) { " | DZIŚ!" } else { "" },
                time_note,
                ev.title,
                loc
            ));
        }
    }

    // 7. Notatki i wycinki z bazy wiedzy
    if !input.note_titles.is_empty() {
        ctx.push_str("\n[DOSTĘPNE NOTATKI W ZAKRESIE]\n");
        let list: Vec<String> = input
            .note_titles
            .iter()
            .take(15)
            .map(|(pname, title)| {
                if input.target_project_id.is_none() {
                    format!("{title} ({pname})")
                } else {
                    title.clone()
                }
            })
            .collect();
        ctx.push_str(&format!("- {}\n", list.join(", ")));
    }

    if !input.related_notes.is_empty() {
        ctx.push_str("\n[PASUJĄCE FRAGMENTY NOTATEK (.NVT)]\n");
        for n in input.related_notes.iter().take(5) {
            ctx.push_str(&format!(
                "- [{}] Notatka '{}': {}\n",
                n.project_name, n.title, n.snippet
            ));
        }
    }

    ctx.push_str(&format!(
        "\n=== PYTANIE UŻYTKOWNIKA ===\n{}\n",
        clean_user_query(input.user_query)
    ));

    ctx
}

pub async fn run_novus_analysis(
    db: &Database,
    query: &str,
    target_project_id: Option<&str>,
    spectrum_mode: Option<&str>,
    history_turns: &[(String, String)],
) -> Result<NovusResponse, String> {
    let scoped_pid = target_project_id
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && *s != "all");
    let effective_mode = normalize_spectrum_mode(spectrum_mode, query);

    let now_local = Local::now();
    let today = now_local.format("%Y-%m-%d").to_string();
    let window_start = (now_local - Duration::days(1)).format("%Y-%m-%d").to_string();
    let window_end = (now_local + Duration::days(14)).format("%Y-%m-%d").to_string();

    // 1. Pojedynczy bezpieczny odczyt stanu projektów, kolumn, sprintów, zadań i notatek
    let (projects, columns, sprints, all_tasks, all_notes) = {
        let conn = db.writer_conn();

        let mut stmt_p = conn
            .prepare(
                "SELECT id, name, short_desc, target_date, has_sprints
                 FROM projects WHERE is_archived = 0
                 ORDER BY sort_order ASC, created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let projs: Vec<ProjectDigest> = stmt_p
            .query_map([], |r| {
                Ok(ProjectDigest {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    short_desc: r.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    target_date: r.get(3)?,
                    has_sprints: r.get::<_, Option<i32>>(4)?.unwrap_or(0) == 1,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let mut stmt_c = conn
            .prepare(
                "SELECT id, project_id, name, is_done, wip_limit
                 FROM kanban_columns ORDER BY sort_order ASC",
            )
            .map_err(|e| e.to_string())?;
        let cols: Vec<ColumnDigest> = stmt_c
            .query_map([], |r| {
                Ok(ColumnDigest {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    name: r.get(2)?,
                    is_done: r.get::<_, Option<i32>>(3)?.unwrap_or(0) == 1,
                    wip_limit: r.get::<_, Option<i32>>(4)?.unwrap_or(0),
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let mut stmt_s = conn
            .prepare(
                "SELECT id, project_id, name, goal, start_date, end_date, is_active, is_completed, velocity, created_at
                 FROM sprints ORDER BY is_active DESC, start_date DESC",
            )
            .map_err(|e| e.to_string())?;
        let sprs: Vec<Sprint> = stmt_s
            .query_map([], |r| {
                Ok(Sprint {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    name: r.get(2)?,
                    goal: r.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    start_date: r.get(4)?,
                    end_date: r.get(5)?,
                    is_active: r.get::<_, Option<i32>>(6)?.unwrap_or(0) == 1,
                    is_completed: r.get::<_, Option<i32>>(7)?.unwrap_or(0) == 1,
                    velocity: r.get(8)?,
                    created_at: r.get(9)?,
                })
            })
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let mut stmt_t = conn
            .prepare(
                "SELECT id, project_id, column_id, sprint_id, title, description, priority,
                        sort_order, created_at, updated_at, completed_at, due_date,
                        estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id,
                        source, sync_status, short_id, assignee_id, scheduled_date
                 FROM tasks ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let tasks_iter = stmt_t
            .query_map([], crate::db::tasks::parse_task_row)
            .map_err(|e| e.to_string())?;
        let tasks: Vec<Task> = tasks_iter.flatten().collect();

        let mut stmt_n = conn
            .prepare("SELECT id, project_id, title, content FROM notes ORDER BY updated_at DESC")
            .map_err(|e| e.to_string())?;
        let notes: Vec<(String, String, String, String)> = stmt_n
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        (projs, cols, sprs, tasks, notes)
    };

    // Wydarzenia kalendarza z okna [wczoraj .. +14 dni]
    let all_window_events = calendar::list_calendar_events(
        db,
        Some(&window_start),
        Some(&window_end),
        None,
    )
    .unwrap_or_default();

    let scoped_events: Vec<CalendarEvent> = all_window_events
        .into_iter()
        .filter(|e| match scoped_pid {
            Some(pid) => e.project_id.as_deref() == Some(pid) || e.project_id.is_none(),
            None => true,
        })
        .collect();

    let get_proj_name = |pid: &str| -> String {
        projects
            .iter()
            .find(|p| p.id == pid)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "Inny projekt".to_string())
    };

    // 2. Analiza blokerów, opóźnień i statystyk zakresu
    let mut identified_problems = Vec::new();
    let mut related_tasks = Vec::new();
    let mut open_tasks_count = 0usize;
    let mut overdue_tasks_count = 0usize;
    let mut today_tasks_count = 0usize;

    for t in &all_tasks {
        if let Some(pid) = scoped_pid {
            if t.project_id != pid {
                continue;
            }
        }

        let is_completed = t.completed_at.is_some();
        if is_completed {
            continue;
        }
        open_tasks_count += 1;

        let short_id = t.short_id.clone().unwrap_or_else(|| {
            t.id.chars().take(4).collect::<String>().to_lowercase()
        });

        let due_day = t.due_date.as_deref().and_then(|d| d.get(..10));
        let sched_day = t.scheduled_date.as_deref().and_then(|d| d.get(..10));
        if due_day == Some(today.as_str()) || sched_day == Some(today.as_str()) {
            today_tasks_count += 1;
        }

        let is_overdue = due_day.is_some_and(|d| d < today.as_str());
        if is_overdue {
            overdue_tasks_count += 1;
            identified_problems.push(format!(
                "Przekroczony termin w [{}]: {} (termin: {}, #{short_id})",
                get_proj_name(&t.project_id),
                t.title,
                due_day.unwrap_or_default()
            ));
            related_tasks.push(NovusRelatedTask {
                id: t.id.clone(),
                short_id,
                title: t.title.clone(),
                project_name: get_proj_name(&t.project_id),
                priority: t.priority.as_str().to_string(),
                is_completed: false,
            });
        } else if t.priority == Priority::Critical {
            identified_problems.push(format!(
                "Krytyczne zadanie w [{}]: {} (#{short_id})",
                get_proj_name(&t.project_id),
                t.title
            ));
            related_tasks.push(NovusRelatedTask {
                id: t.id.clone(),
                short_id,
                title: t.title.clone(),
                project_name: get_proj_name(&t.project_id),
                priority: t.priority.as_str().to_string(),
                is_completed: false,
            });
        }
    }

    // 3. Wyszukiwanie rozwiązań w notatkach (priorytetowo w aktywnym projekcie)
    let cleaned_query = clean_user_query(query);
    let search_tokens: Vec<String> = cleaned_query
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
        .filter(|w| w.chars().count() >= 3)
        .map(|s| s.to_string())
        .collect();

    let scoped_notes: Vec<(String, String, String, String)> = all_notes
        .into_iter()
        .filter(|(_, pid, _, _)| scoped_pid.map_or(true, |target| pid == target))
        .collect();

    let note_titles: Vec<(String, String)> = scoped_notes
        .iter()
        .map(|(_, pid, title, _)| (get_proj_name(pid), title.clone()))
        .collect();

    let mut related_notes = Vec::new();
    for (nid, pid, title, content) in &scoped_notes {
        let content_lower = content.to_lowercase();
        let title_lower = title.to_lowercase();

        let matches = if search_tokens.is_empty() {
            content_lower.contains("fix")
                || content_lower.contains("rozwiązani")
                || content_lower.contains("decyzj")
                || content_lower.contains("uwaga")
                || content_lower.contains("błąd")
                || content_lower.contains("architektur")
        } else {
            search_tokens
                .iter()
                .any(|tok| title_lower.contains(tok) || content_lower.contains(tok))
        };

        if matches {
            let snippet = extract_relevant_excerpt(content, &search_tokens, 320);
            related_notes.push(NovusRelatedNote {
                id: nid.clone(),
                title: title.clone(),
                project_name: get_proj_name(pid),
                snippet,
            });
            if related_notes.len() >= 8 {
                break;
            }
        }
    }

    // Jeśli żaden token nie pasował, dołącz chociaż 2 ostatnio edytowane notatki zakresu jako kontekst
    if related_notes.is_empty() {
        for (nid, pid, title, content) in scoped_notes.iter().take(2) {
            related_notes.push(NovusRelatedNote {
                id: nid.clone(),
                title: title.clone(),
                project_name: get_proj_name(pid),
                snippet: safe_snippet(content.trim(), 240),
            });
        }
    }

    let active_sprint_name = sprints
        .iter()
        .find(|s| s.is_active && scoped_pid.map_or(true, |pid| s.project_id == pid))
        .map(|s| s.name.clone());

    let context_stats = NovusContextStats {
        projects_count: if scoped_pid.is_some() { 1 } else { projects.len() },
        open_tasks_count,
        overdue_tasks_count,
        today_tasks_count,
        upcoming_events_count: scoped_events.len(),
        notes_count: scoped_notes.len(),
        active_sprint_name,
    };

    // 4. Wywołanie modelu LLM (z respektowaną temperaturą, historią tury oraz limitem tokenów)
    let settings = settings::load_settings();
    let ai_cfg = settings.ai;
    let mut llm_error: Option<String> = None;

    if ai_cfg.enabled && !ai_cfg.api_url.trim().is_empty() {
        let system_prompt = build_system_prompt(effective_mode);
        let prompt_input = NovusPromptInput {
            today: &today,
            target_project_id: scoped_pid,
            projects: &projects,
            columns: &columns,
            sprints: &sprints,
            tasks: &all_tasks,
            events: &scoped_events,
            note_titles: &note_titles,
            related_notes: &related_notes,
            identified_problems: &identified_problems,
            stats: &context_stats,
            user_query: query,
        };
        let current_user_prompt = build_context_user_prompt(&prompt_input);

        let mut messages = vec![LlmMessage {
            role: "system".to_string(),
            content: system_prompt,
        }];

        // Wstrzykujemy ostatnie tury konwersacji dla spójności wątkowej (zachowując budżet małych modeli lokalnych)
        let recent_history_start = history_turns.len().saturating_sub(8);
        for (role, content) in &history_turns[recent_history_start..] {
            if role == "user" || role == "assistant" {
                messages.push(LlmMessage {
                    role: role.clone(),
                    content: safe_snippet(content.trim(), 1200),
                });
            }
        }

        messages.push(LlmMessage {
            role: "user".to_string(),
            content: current_user_prompt,
        });

        let temp = ai_cfg.temperature.clamp(0.0, 1.2);
        let max_tokens = Some((ai_cfg.context_max_tokens / 4).clamp(512, 2048));

        match crate::ai::client::query_llm_chat(
            &ai_cfg.api_url,
            &ai_cfg.api_key,
            &ai_cfg.model,
            temp,
            max_tokens,
            &messages,
            120,
        )
        .await
        {
            Ok(reply) => {
                let suggested_tasks = extract_suggested_tasks(&reply.content, &identified_problems);
                return Ok(NovusResponse {
                    message: reply.content,
                    identified_problems,
                    related_notes,
                    related_tasks,
                    suggested_tasks,
                    conversation_id: None,
                    model_used: Some(reply.model_used),
                    llm_error: None,
                    context_stats: Some(context_stats),
                });
            }
            Err(e) => {
                log::warn!("Novus LLM call failed, falling back to offline summary: {e}");
                llm_error = Some(e);
            }
        }
    }

    // 5. Uczciwa odpowiedź heurystyczna offline (z widocznym ostrzeżeniem, jeśli zawiódł skonfigurowany LLM)
    let mut msg = String::new();
    if let Some(ref err) = llm_error {
        msg.push_str(&format!(
            "warn{{\nNie udało się uzyskać odpowiedzi od skonfigurowanego modelu AI ({err}). Poniżej przedstawiam zwięzły raport z lokalnej bazy danych SQLite.\n}}\n\n"
        ));
    }

    msg.push_str(&format!(
        "### Przegląd zakresu ({today})\n\n\
Aktywne projekty w zakresie: *{{{}}} | Otwarte zadania: *{{{}}} (na dziś: *{{{}}}, po terminie: *{{{}}}) | Wydarzenia (14 dni): *{{{}}} | Notatki: *{{{}}}.\n",
        context_stats.projects_count,
        context_stats.open_tasks_count,
        context_stats.today_tasks_count,
        context_stats.overdue_tasks_count,
        context_stats.upcoming_events_count,
        context_stats.notes_count
    ));

    if !identified_problems.is_empty() {
        msg.push_str(&format!(
            "\n#### Wykryte blokery i opóźnienia ({})\n",
            identified_problems.len()
        ));
        for p in identified_problems.iter().take(6) {
            msg.push_str(&format!("- {p}\n"));
        }
    } else {
        msg.push_str("\ntip{\nBrak zadań krytycznych lub po terminie w wybranym zakresie.\n}\n");
    }

    if !scoped_events.is_empty() {
        msg.push_str("\n#### Najbliższy kalendarz\n");
        for ev in scoped_events.iter().take(5) {
            let sid = ev
                .short_id
                .clone()
                .unwrap_or_else(|| ev.id.chars().take(4).collect());
            msg.push_str(&format!(
                "- @event{{{sid}}} {} ({})\n",
                ev.title,
                ev.event_date.replace('T', " ")
            ));
        }
    }

    if !ai_cfg.enabled {
        msg.push_str(
            "\nnote{\nAsystent LLM jest obecnie wyłączony w Ustawieniach (AI i Integracje). Włącz LM Studio lub Ollama, aby prowadzić pełną konwersację wieloturową.\n}",
        );
    }

    let suggested_tasks = extract_suggested_tasks(&msg, &identified_problems);

    Ok(NovusResponse {
        message: msg,
        identified_problems,
        related_notes,
        related_tasks,
        suggested_tasks,
        conversation_id: None,
        model_used: Some("offline-heuristic".to_string()),
        llm_error,
        context_stats: Some(context_stats),
    })
}

pub fn extract_suggested_tasks(message: &str, identified_problems: &[String]) -> Vec<NovusSuggestedTask> {
    let mut tasks = Vec::new();
    let verbs = [
        "napraw",
        "popraw",
        "dodaj",
        "wdroż",
        "wdróż",
        "zaimplementuj",
        "stwórz",
        "utwórz",
        "przygotuj",
        "zaktualizuj",
        "sprawdź",
        "przetestuj",
        "rozwiąż",
        "optymalizuj",
        "zintegruj",
        "dokonaj",
        "opracuj",
        "przeanalizuj",
        "odblokuj",
        "pilne",
        "usuń",
        "zaplanuj",
        "zweryfikuj",
        "skonsultuj",
        "dokończ",
        "podziel",
        "implement",
        "fix",
        "add",
        "create",
        "update",
        "test",
        "review",
    ];

    for line in message.lines() {
        let trimmed = line.trim();
        let cleaned = if let Some(stripped) = trimmed.strip_prefix("+[] ") {
            Some((stripped, true))
        } else if let Some(stripped) = trimmed.strip_prefix("+[ ] ") {
            Some((stripped, true))
        } else if let Some(stripped) = trimmed.strip_prefix("- [ ] ") {
            Some((stripped, true))
        } else if let Some(stripped) = trimmed.strip_prefix("* [ ] ") {
            Some((stripped, true))
        } else if let Some(stripped) = trimmed.strip_prefix("- ") {
            Some((stripped, false))
        } else if let Some(stripped) = trimmed.strip_prefix("* ") {
            Some((stripped, false))
        } else if let Some(stripped) = trimmed.strip_prefix("• ") {
            Some((stripped, false))
        } else if trimmed.chars().next().is_some_and(|c| c.is_ascii_digit()) && trimmed.contains(". ") {
            trimmed.split_once(". ").map(|(_, rest)| (rest, false))
        } else {
            None
        };

        if let Some((raw_item, is_explicit_checkbox)) = cleaned {
            // Usuwamy opcjonalny sufix @task{...} i ozdobniki markdown/NVT przed ewaluacją tytułu
            let without_tag = raw_item
                .split("@task{")
                .next()
                .unwrap_or(raw_item)
                .trim();
            let clean_title = without_tag
                .replace("**", "")
                .replace("*{", "")
                .replace('}', "")
                .trim()
                .to_string();

            if clean_title.len() >= 6 && clean_title.len() <= 140 && !clean_title.starts_with('#') {
                let lower = clean_title.to_lowercase();
                let matches_verb = verbs.iter().any(|v| lower.starts_with(v));
                if is_explicit_checkbox || matches_verb {
                    tasks.push(NovusSuggestedTask {
                        title: clean_title,
                        description: "Zaproponowane przez Novus AI na podstawie bieżącej analizy projektu.".to_string(),
                        priority: if lower.contains("krytycz") || lower.contains("piln") || lower.contains("urgent") {
                            "high".to_string()
                        } else {
                            "medium".to_string()
                        },
                        estimated_hours: Some(2.0),
                    });
                    if tasks.len() >= 10 {
                        break;
                    }
                }
            }
        }
    }

    if tasks.is_empty() {
        for p in identified_problems.iter().take(4) {
            let title = if p.starts_with("Krytyczne zadanie") {
                format!("Odblokuj: {}", p.split(':').nth(1).unwrap_or(p).trim())
            } else if p.starts_with("Przekroczony termin") {
                format!("Pilne domknięcie: {}", p.split(':').nth(1).unwrap_or(p).trim())
            } else {
                format!("Rozwiąż: {p}")
            };

            tasks.push(NovusSuggestedTask {
                title,
                description: format!("Automatyczny atom naprawczy wygenerowany z blokera: {p}"),
                priority: if p.contains("Krytyczne") {
                    "critical".to_string()
                } else {
                    "high".to_string()
                },
                estimated_hours: Some(3.0),
            });
        }
    }

    tasks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_safe_snippet_with_multibyte_utf8_and_emojis() {
        let mut s = "a".repeat(178);
        s.push_str("🛡");
        s.push_str(" dalsza treść notatki z polskimi znakami: ąęśćółźż");

        let snippet = safe_snippet(&s, 180);
        assert!(snippet.ends_with("..."));
        assert_eq!(snippet.chars().count(), 183);

        let short_s = "Krótka notatka ⚡ 🛡 ąę";
        assert_eq!(safe_snippet(short_s, 180), short_s);
    }

    #[test]
    fn test_extract_relevant_excerpt_centers_around_keyword() {
        let prefix = "Wstęp do dokumentu projektowego. ".repeat(10);
        let body = "KRYTYCZNA DECYZJA: Wybrano silnik SQLite WAL z pojedynczym muteksem zapisu.";
        let full = format!("{prefix}{body}");
        let tokens = vec!["decyzja".to_string()];
        let excerpt = extract_relevant_excerpt(&full, &tokens, 160);
        assert!(excerpt.contains("KRYTYCZNA DECYZJA"));
    }

    #[test]
    fn test_system_prompt_teaches_valid_nvt_without_hallucinated_directives() {
        let sys = build_system_prompt("krystalizacja");
        assert!(sys.contains("*{pogrubienie}"));
        assert!(sys.contains("@event{short_id}"));
        assert!(sys.contains("calendar{days=7"));
        assert!(sys.contains("NIE istnieje @callout"));
    }

    #[test]
    fn test_build_context_user_prompt_includes_events_sprint_columns_and_date() {
        let projs = vec![ProjectDigest {
            id: "p1".to_string(),
            name: "Lightless VR".to_string(),
            short_desc: "Gra VR audio".to_string(),
            target_date: Some("2026-12-20".to_string()),
            has_sprints: true,
        }];
        let cols = vec![ColumnDigest {
            id: "c1".to_string(),
            project_id: "p1".to_string(),
            name: "To Do".to_string(),
            is_done: false,
            wip_limit: 5,
        }];
        let sprints = vec![Sprint {
            id: "s1".to_string(),
            project_id: "p1".to_string(),
            name: "Sprint 6".to_string(),
            goal: "Optymalizacja HRTF".to_string(),
            start_date: "2026-11-10".to_string(),
            end_date: "2026-11-24".to_string(),
            is_active: true,
            is_completed: false,
            velocity: None,
            created_at: "2026-11-10".to_string(),
        }];
        let events = vec![CalendarEvent {
            id: "ev1234".to_string(),
            short_id: Some("ev12".to_string()),
            project_id: Some("p1".to_string()),
            title: "Konsultacje promotora".to_string(),
            description: String::new(),
            event_date: "2026-11-12T10:00".to_string(),
            end_date: Some("2026-11-12T11:30".to_string()),
            event_type: "meeting".to_string(),
            color: "#3b82f6".to_string(),
            all_day: false,
            location: "Budynek C-3".to_string(),
            created_at: "2026-11-10".to_string(),
            updated_at: "2026-11-10".to_string(),
        }];
        let stats = NovusContextStats {
            projects_count: 1,
            open_tasks_count: 3,
            overdue_tasks_count: 0,
            today_tasks_count: 1,
            upcoming_events_count: 1,
            notes_count: 2,
            active_sprint_name: Some("Sprint 6".to_string()),
        };

        let prompt = build_context_user_prompt(&NovusPromptInput {
            today: "2026-11-12",
            target_project_id: Some("p1"),
            projects: &projs,
            columns: &cols,
            sprints: &sprints,
            tasks: &[],
            events: &events,
            note_titles: &[("Lightless VR".to_string(), "Architektura Audio".to_string())],
            related_notes: &[],
            identified_problems: &[],
            stats: &stats,
            user_query: "[Spektrum Iskra] Co mam dziś w planie?",
        });

        assert!(prompt.contains("Dzisiejsza data: 2026-11-12"));
        assert!(prompt.contains("cel projektu: 2026-12-20"));
        assert!(prompt.contains("Sprint 6"));
        assert!(prompt.contains("@event{ev12}"));
        assert!(prompt.contains("Budynek C-3"));
        assert!(prompt.contains("Co mam dziś w planie?"));
    }

    #[test]
    fn test_extract_suggested_tasks_parses_bold_and_nvt_items() {
        let msg = "Propozycje:\n- **Zaimplementuj zapis historii konwersacji** do SQLite\n+[] Dodać testy migracji @task{priority=high}";
        let parsed = extract_suggested_tasks(msg, &[]);
        assert_eq!(parsed.len(), 2);
        assert!(parsed[0].title.starts_with("Zaimplementuj zapis"));
        assert!(!parsed[0].title.contains("**"));
        assert_eq!(parsed[1].title, "Dodać testy migracji");
    }
}
