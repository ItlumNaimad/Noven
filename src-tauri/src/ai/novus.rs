use crate::db::connection::Database;
use crate::settings;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct NovusResponse {
    pub message: String,
    pub identified_problems: Vec<String>,
    pub related_notes: Vec<NovusRelatedNote>,
    pub related_tasks: Vec<NovusRelatedTask>,
    pub suggested_tasks: Vec<NovusSuggestedTask>,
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

/// Bezpieczne obcinanie tekstu do `max_chars` znaków Unicode bez ryzyka paniki na granicach bajtów UTF-8.
pub fn safe_snippet(s: &str, max_chars: usize) -> String {
    match s.char_indices().nth(max_chars) {
        Some((idx, _)) => format!("{}...", &s[..idx]),
        None => s.to_string(),
    }
}

pub async fn run_novus_analysis(
    db: &Database,
    query: &str,
    target_project_id: Option<&str>,
) -> Result<NovusResponse, String> {
    // 1. Bezpieczne odpytanie bazy w pojedynczym bloku locka
    let (projects, all_tasks, all_notes) = {
        let conn = db.writer.lock().unwrap();

        let mut stmt_p = conn
            .prepare("SELECT id, name FROM projects WHERE is_archived = 0")
            .map_err(|e| e.to_string())?;
        let projs: Vec<(String, String)> = stmt_p
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        let mut stmt_t = conn
            .prepare(
                "SELECT id, project_id, column_id, sprint_id, title, description, priority, 
                        sort_order, created_at, updated_at, completed_at, due_date, 
                        estimated_hours, actual_hours, is_active, nvt_source_id, nvt_checkbox_id, 
                        source, sync_status, short_id, assignee_id 
                 FROM tasks ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let tasks_iter = stmt_t
            .query_map([], crate::db::tasks::parse_task_row)
            .map_err(|e| e.to_string())?;
        let mut tasks = Vec::new();
        for task in tasks_iter.flatten() {
            tasks.push(task);
        }

        let mut stmt_n = conn
            .prepare("SELECT id, project_id, title, content FROM notes")
            .map_err(|e| e.to_string())?;
        let notes: Vec<(String, String, String, String)> = stmt_n
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .map_err(|e| e.to_string())?
            .filter_map(|r| r.ok())
            .collect();

        (projs, tasks, notes)
    };

    let get_proj_name = |pid: &str| -> String {
        projects
            .iter()
            .find(|(id, _)| id == pid)
            .map(|(_, name)| name.clone())
            .unwrap_or_else(|| "Inny projekt".to_string())
    };

    // 2. Analiza problemów i zadań
    let mut identified_problems = Vec::new();
    let mut related_tasks = Vec::new();
    let today = chrono::Utc::now().to_rfc3339()[..10].to_string();

    for t in &all_tasks {
        let is_target = match target_project_id {
            Some(pid) => t.project_id == pid,
            None => true,
        };

        if !is_target {
            continue;
        }

        let is_completed = t.completed_at.is_some();
        let short_id = t.short_id.clone().unwrap_or_else(|| {
            match t.id.char_indices().nth(4) {
                Some((idx, _)) => t.id[..idx].to_string(),
                None => t.id.clone(),
            }
        });

        if !is_completed {
            if t.priority == crate::db::models::Priority::Critical {
                identified_problems.push(format!(
                    "Krytyczne zadanie w [{}]: {} (#{short_id})",
                    get_proj_name(&t.project_id),
                    t.title
                ));
                related_tasks.push(NovusRelatedTask {
                    id: t.id.clone(),
                    short_id: short_id.clone(),
                    title: t.title.clone(),
                    project_name: get_proj_name(&t.project_id),
                    priority: t.priority.as_str().to_string(),
                    is_completed: false,
                });
            } else if let Some(ref due) = t.due_date {
                if due < &today {
                    identified_problems.push(format!(
                        "Przekroczony termin w [{}]: {} (termin: {due})",
                        get_proj_name(&t.project_id),
                        t.title
                    ));
                    related_tasks.push(NovusRelatedTask {
                        id: t.id.clone(),
                        short_id: short_id.clone(),
                        title: t.title.clone(),
                        project_name: get_proj_name(&t.project_id),
                        priority: t.priority.as_str().to_string(),
                        is_completed: false,
                    });
                }
            }
        }
    }

    // 3. Wyszukiwanie rozwiązań w notatkach (Atomy Rozwiązań z Bazy Wiedzy)
    let search_tokens: Vec<String> = query
        .to_lowercase()
        .split_whitespace()
        .filter(|w| w.len() >= 3)
        .map(|s| s.to_string())
        .collect();

    let mut related_notes = Vec::new();

    for (nid, pid, title, content) in all_notes {
        let content_lower = content.to_lowercase();
        let title_lower = title.to_lowercase();

        let mut matches = false;
        if search_tokens.is_empty() {
            if content_lower.contains("fix")
                || content_lower.contains("rozwiązani")
                || content_lower.contains("decyzj")
                || content_lower.contains("uwaga")
                || content_lower.contains("błąd")
            {
                matches = true;
            }
        } else {
            for tok in &search_tokens {
                if title_lower.contains(tok) || content_lower.contains(tok) {
                    matches = true;
                    break;
                }
            }
        }

        if matches {
            let snippet = safe_snippet(&content, 180);

            related_notes.push(NovusRelatedNote {
                id: nid,
                title,
                project_name: get_proj_name(&pid),
                snippet,
            });

            if related_notes.len() >= 8 {
                break;
            }
        }
    }

    // 4. Czy użytkownik ma włączone AI?
    let settings = settings::load_settings();
    let ai_cfg = settings.ai;

    if ai_cfg.enabled && !ai_cfg.api_url.is_empty() {
        let system_prompt = "Jesteś 'Novus' — inteligentnym, wszechstronnym i partnerskim asystentem AI oraz orkiestratorem projektów w ekosystemie Noven. \
W Noven posługujemy się spójną, unikalną terminologią: \
• ⚡ KATALIZATOR — pierwszy init, kickoff i wygenerowanie szkieletu nowego projektu, \
• 💎 KRYSTALIZACJA — rozbudowa, dekompozycja i rozpiska pomysłów lub notatek na czystą, wykonalną strukturę, \
• 🌈 PRYZMAT — wgląd w pełne spektrum postępów, wykresy, burndown, tempo i ogólny status zdrowia projektów, \
• ✨ ISKRA — energia iteracji, bieżący sprint, cele, tempo pracy i focus czasowy (Pomodoro / Sprint Timer), \
• ⚛️ ATOMY — podstawowe, proste zadania oraz wyciągnięte z bazy wiedzy gotowe rozwiązania (tzw. Atomy Rozwiązań). \
Rozmawiaj w sposób swobodny, naturalny, błyskotliwy i bezpośredni po polsku. Masz pełną swobodę ekspresji — nie trzymaj się sztywnych, sztucznych szablonów ani korporacyjnego żargonu. \
Jeśli użytkownik zadaje pytania, dyskutuje, planuje, prosi o pomysły, kod, strategię lub analizę, odpowiadaj ciekawie, po ludzku, wyczerpująco i z wyczuciem. \
Gdy jest to pomocne, wplataj w rozmowę kontekst projektów, iskier (sprintów), pryzmatu oraz atomów zadań i rozwiązań. Bądź proaktywny, przyjazny i partnerski.";

        let mut context_summary = format!(
            "KONTEKST PROJEKTÓW W NOVEN:\nLiczba aktywnych projektów: {}\nŁączna liczba atomów (zadań): {}\n",
            projects.len(),
            all_tasks.len()
        );

        if !identified_problems.is_empty() {
            context_summary.push_str("\nWYKRYTE POTENCJALNE BLOKERY / ZAGROŻONE ATOMY:\n");
            for p in identified_problems.iter().take(6) {
                context_summary.push_str(&format!("- {p}\n"));
            }
        }

        if !related_notes.is_empty() {
            context_summary.push_str("\nODNALEZIONE ATOMY ROZWIĄZAŃ (Z NOTATEK I BAZY WIEDZY):\n");
            for n in related_notes.iter().take(5) {
                context_summary.push_str(&format!(
                    "- [Projekt: {}] Notatka '{}': {}\n",
                    n.project_name, n.title, n.snippet
                ));
            }
        }

        let user_prompt = format!(
            "{context_summary}\nWIADOMOŚĆ / ZAPYTANIE UŻYTKOWNIKA:\n\"{query}\"\n\nOdpowiedz swobodnie, merytorycznie i po ludzku na zapytanie użytkownika. Odnieś się do kontekstu projektów gdy jest to potrzebne. Jeśli proponujesz zadania lub kroki naprawcze, wskaż je czytelnie w punktach (np. '- Zaimplementuj...', '- Popraw...')."
        );

        let temp = if ai_cfg.temperature < 0.6 { 0.8 } else { ai_cfg.temperature };

        match crate::ai::client::query_llm(
            &ai_cfg.api_url,
            &ai_cfg.api_key,
            &ai_cfg.model,
            temp,
            system_prompt,
            &user_prompt,
        )
        .await
        {
            Ok(ai_msg) => {
                let suggested_tasks = extract_suggested_tasks(&ai_msg, &identified_problems);
                return Ok(NovusResponse {
                    message: ai_msg,
                    identified_problems,
                    related_notes,
                    related_tasks,
                    suggested_tasks,
                });
            }
            Err(e) => {
                log::warn!("Novus LLM call failed, falling back to heuristic: {e}");
            }
        }
    }

    // Heurystyczna odpowiedź offline
    let mut msg = format!(
        "Cześć! Jestem **Novus** — Twój asystent i orkiestrator w Noven.\n\n\
Aktualnie w Twojej przestrzeni znajduje się **{}** projektów oraz **{}** atomów zadań.\n",
        projects.len(),
        all_tasks.len()
    );

    if !identified_problems.is_empty() {
        msg.push_str(&format!(
            "\n⚠️ **Kwestie, na które warto zerknąć (wykryto: {}):**\n",
            identified_problems.len()
        ));
        for p in identified_problems.iter().take(5) {
            msg.push_str(&format!("• {p}\n"));
        }
    } else {
        msg.push_str("\n✨ Wszystko wygląda świetnie — wszystkie atomy zadań i terminy są pod kontrolą.\n");
    }

    if !related_notes.is_empty() {
        msg.push_str(&format!(
            "\n⚛️ **Atomy Rozwiązań z Twojej bazy wiedzy ({}):**\n\
Odnaleziono notatki z pasującymi rozwiązaniami. Kliknij poniżej, by zapoznać się ze szczegółami.\n",
            related_notes.len()
        ));
    }

    if !ai_cfg.enabled {
        msg.push_str(
            "\n*(Wskazówka: Włącz serwer w LM Studio np. `http://127.0.0.1:1234` i aktywuj AI w Ustawieniach, byśmy mogli swobodnie dyskutować, krystalizować zadania i analizować postępy w Pryzmacie!)*",
        );
    }

    let suggested_tasks = extract_suggested_tasks(&msg, &identified_problems);

    Ok(NovusResponse {
        message: msg,
        identified_problems,
        related_notes,
        related_tasks,
        suggested_tasks,
    })
}

pub fn extract_suggested_tasks(message: &str, identified_problems: &[String]) -> Vec<NovusSuggestedTask> {
    let mut tasks = Vec::new();

    // 1. Sprawdzamy czy treść wiadomości zawiera wylistowane punkty zadań
    for line in message.lines() {
        let trimmed = line.trim();
        let cleaned = if let Some(stripped) = trimmed.strip_prefix("- [ ] ") {
            Some(stripped)
        } else if let Some(stripped) = trimmed.strip_prefix("* [ ] ") {
            Some(stripped)
        } else if let Some(stripped) = trimmed.strip_prefix("- ") {
            Some(stripped)
        } else if let Some(stripped) = trimmed.strip_prefix("* ") {
            Some(stripped)
        } else if let Some(stripped) = trimmed.strip_prefix("• ") {
            Some(stripped)
        } else if trimmed.chars().next().is_some_and(|c| c.is_ascii_digit()) && trimmed.contains(". ") {
            trimmed.split_once(". ").map(|(_, rest)| rest)
        } else {
            None
        };

        if let Some(item) = cleaned {
            let item_trimmed = item.trim();
            if item_trimmed.len() >= 6 && item_trimmed.len() <= 140 && !item_trimmed.starts_with('#') {
                let lower = item_trimmed.to_lowercase();
                if lower.starts_with("napraw")
                    || lower.starts_with("popraw")
                    || lower.starts_with("dodaj")
                    || lower.starts_with("wdroż")
                    || lower.starts_with("zaimplementuj")
                    || lower.starts_with("stwórz")
                    || lower.starts_with("przygotuj")
                    || lower.starts_with("zaktualizuj")
                    || lower.starts_with("sprawdź")
                    || lower.starts_with("przetestuj")
                    || lower.starts_with("rozwiąż")
                    || lower.starts_with("optymalizuj")
                    || lower.starts_with("zintegruj")
                    || lower.starts_with("dokonaj")
                    || lower.starts_with("opracuj")
                    || lower.starts_with("przeanalizuj")
                    || lower.starts_with("odblokuj")
                    || lower.starts_with("pilne")
                {
                    tasks.push(NovusSuggestedTask {
                        title: item_trimmed.to_string(),
                        description: "Zaproponowane przez Novus AI na podstawie bieżącej analizy projektu.".to_string(),
                        priority: if lower.contains("krytycz") || lower.contains("piln") {
                            "high".to_string()
                        } else {
                            "medium".to_string()
                        },
                        estimated_hours: Some(2.0),
                    });
                }
            }
        }
    }

    // 2. Jeśli nie wyekstrahowano jawnych zadań, wygeneruj z wykrytych blokerów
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
        // Ciąg gdzie 180 bajt wypada dokładnie wewnątrz 4-bajtowego emoji '🛡' (błędy z logu usera: bajty 178..182)
        let mut s = "a".repeat(178);
        s.push_str("🛡");
        s.push_str(" dalsza treść notatki z polskimi znakami: ąęśćółźż");

        // Wcześniejszy kod &content[..180] panikował: "end byte index 180 is not a char boundary; it is inside '🛡'"
        let snippet = safe_snippet(&s, 180);
        assert!(snippet.ends_with("..."));
        assert_eq!(snippet.chars().count(), 183); // 180 znaków + "..."

        let short_s = "Krótka notatka ⚡ 🛡 ąę";
        assert_eq!(safe_snippet(short_s, 180), short_s);
    }
}
