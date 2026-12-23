use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use crate::api_server::error::ApiError;
use crate::api_server::routes::{check_optimistic_timestamp, resolve_request_source, AppState};
use crate::db::calendar;
use crate::db::models::CalendarEvent;
use crate::events::DomainEvent;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/cockpit", get(get_daily_cockpit))
        .route("/api/calendar/week", get(get_week_schedule_handler))
        .route("/api/calendar/events", get(list_events).post(create_event))
        .route("/api/calendar/events/:eid", get(get_event).put(update_event).delete(delete_event))
        .route("/api/calendar/import-ics", post(import_ics_handler))
}

async fn get_daily_cockpit(
    State(state): State<AppState>,
) -> Result<impl IntoResponse, ApiError> {
    let data = calendar::get_daily_cockpit_data(&state.db)?;
    Ok(Json(data))
}

#[derive(Deserialize)]
pub struct WeekScheduleQuery {
    pub week_start: Option<String>,
    pub project_id: Option<String>,
}

async fn get_week_schedule_handler(
    State(state): State<AppState>,
    Query(query): Query<WeekScheduleQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let week = calendar::get_week_schedule(
        &state.db,
        query.week_start.as_deref(),
        query.project_id.as_deref(),
    )?;
    Ok(Json(week))
}

#[derive(Deserialize)]
pub struct ListEventsQuery {
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub project_id: Option<String>,
}

async fn list_events(
    State(state): State<AppState>,
    Query(query): Query<ListEventsQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let events = calendar::list_calendar_events(
        &state.db,
        query.start_date.as_deref(),
        query.end_date.as_deref(),
        query.project_id.as_deref(),
    )?;
    Ok(Json(events))
}

async fn get_event(
    State(state): State<AppState>,
    Path(eid): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    match calendar::get_calendar_event(&state.db, &eid)? {
        Some(ev) => Ok(Json(ev)),
        None => Err(ApiError::NotFound(format!("Nie znaleziono wydarzenia: {}", eid))),
    }
}

#[derive(Deserialize)]
pub struct CreateEventPayload {
    pub title: String,
    pub event_date: String,
    pub end_date: Option<String>,
    pub all_day: Option<bool>,
    pub event_type: Option<String>,
    pub color: Option<String>,
    pub project_id: Option<String>,
    pub location: Option<String>,
    pub description: Option<String>,
    pub short_id: Option<String>,
    pub source: Option<String>,
}

fn default_color_for_type(t: &str) -> &'static str {
    match t {
        "deadline" => "#ef4444",
        "lecture" => "#a855f7",
        "exam" => "#f59e0b",
        "call" => "#10b981",
        "meeting" => "#38bdf8",
        _ => "#6366f1",
    }
}

async fn create_event(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<CreateEventPayload>,
) -> Result<impl IntoResponse, ApiError> {
    if payload.title.trim().is_empty() {
        return Err(ApiError::BadRequest("Wymagany tytuł wydarzenia".to_string()));
    }
    if payload.event_date.trim().is_empty() {
        return Err(ApiError::BadRequest("Wymagana data/godzina wydarzenia (event_date)".to_string()));
    }

    let event_type = payload.event_type.unwrap_or_else(|| "event".to_string());
    let has_time = payload.event_date.contains('T') || payload.event_date.contains(' ');
    let all_day = payload.all_day.unwrap_or(!has_time);
    let color = payload
        .color
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_color_for_type(&event_type).to_string());

    let ev = CalendarEvent {
        id: String::new(),
        short_id: payload.short_id,
        project_id: payload.project_id.filter(|s| !s.trim().is_empty()),
        title: payload.title.trim().to_string(),
        description: payload.description.unwrap_or_default(),
        event_date: payload.event_date,
        end_date: payload.end_date.filter(|s| !s.trim().is_empty()),
        event_type,
        color,
        all_day,
        location: payload.location.unwrap_or_default(),
        created_at: String::new(),
        updated_at: String::new(),
    };

    let created = calendar::create_calendar_event(&state.db, ev)?;
    let source = resolve_request_source(&headers, payload.source.as_deref());
    state
        .event_bus
        .publish(DomainEvent::CalendarCreated(created.clone()), source);
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
pub struct UpdateEventPayload {
    pub title: Option<String>,
    pub event_date: Option<String>,
    pub end_date: Option<String>,
    pub all_day: Option<bool>,
    pub event_type: Option<String>,
    pub color: Option<String>,
    pub project_id: Option<String>,
    pub location: Option<String>,
    pub description: Option<String>,
    pub source: Option<String>,
    pub base_updated_at: Option<String>,
}

async fn update_event(
    State(state): State<AppState>,
    Path(eid): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateEventPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let mut existing = calendar::get_calendar_event(&state.db, &eid)?
        .ok_or_else(|| ApiError::NotFound(format!("Nie znaleziono wydarzenia: {}", eid)))?;
    check_optimistic_timestamp(payload.base_updated_at.as_deref(), &existing.updated_at, "wydarzenia")?;

    if let Some(t) = payload.title {
        existing.title = t;
    }
    if let Some(ed) = payload.event_date {
        let inferred_timed = ed.contains('T') || ed.contains(' ');
        existing.event_date = ed;
        if payload.all_day.is_none() {
            existing.all_day = !inferred_timed;
        }
    }
    if let Some(end_d) = payload.end_date {
        existing.end_date = if end_d.trim().is_empty() { None } else { Some(end_d) };
    }
    if let Some(ad) = payload.all_day {
        existing.all_day = ad;
    }
    if let Some(et) = payload.event_type {
        existing.event_type = et;
    }
    if let Some(c) = payload.color {
        existing.color = c;
    }
    if let Some(pid) = payload.project_id {
        existing.project_id = if pid.trim().is_empty() { None } else { Some(pid) };
    }
    if let Some(loc) = payload.location {
        existing.location = loc;
    }
    if let Some(desc) = payload.description {
        existing.description = desc;
    }

    let id = existing.id.clone();
    calendar::update_calendar_event(&state.db, existing)?;
    let updated = calendar::get_calendar_event(&state.db, &id)?
        .ok_or_else(|| ApiError::Internal("Nie udało się odczytać zaktualizowanego wydarzenia".to_string()))?;

    let source = resolve_request_source(&headers, payload.source.as_deref());
    state
        .event_bus
        .publish(DomainEvent::CalendarUpdated(updated.clone()), source);
    Ok(Json(updated))
}

async fn delete_event(
    State(state): State<AppState>,
    Path(eid): Path<String>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, ApiError> {
    let existing = calendar::get_calendar_event(&state.db, &eid)?
        .ok_or_else(|| ApiError::NotFound(format!("Nie znaleziono wydarzenia: {}", eid)))?;

    let source = resolve_request_source(&headers, None);
    calendar::delete_calendar_event(&state.db, &existing.id)?;
    state.event_bus.publish(
        DomainEvent::CalendarDeleted {
            id: existing.id.clone(),
            short_id: existing.short_id.clone(),
        },
        source,
    );
    Ok(Json(serde_json::json!({ "success": true, "id": existing.id })))
}

#[derive(Deserialize)]
pub struct ImportIcsPayload {
    pub ics_content: String,
    pub project_id: Option<String>,
    pub source: Option<String>,
}

async fn import_ics_handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<ImportIcsPayload>,
) -> Result<impl IntoResponse, ApiError> {
    let count = calendar::import_ics_events(
        &state.db,
        &payload.ics_content,
        payload.project_id.as_deref().filter(|s| !s.trim().is_empty()),
    )?;
    let source = resolve_request_source(&headers, payload.source.as_deref());
    state.event_bus.publish(
        DomainEvent::CalendarImported {
            imported_count: count,
            project_id: payload.project_id.clone(),
        },
        source,
    );
    Ok(Json(serde_json::json!({ "success": true, "imported_count": count })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api_server::routes::create_router;
    use crate::db::connection::Database;
    use crate::events::EventBus;
    use tokio::net::TcpListener;

    async fn spawn_test_api(token: &str) -> (u16, Database) {
        let db = Database::new_in_memory().unwrap();
        let event_bus = EventBus::new(128);
        let state = AppState {
            db: db.clone(),
            token: token.to_string(),
            app_handle: None,
            event_bus,
            active_context: crate::context::ActiveContextStore::new(),
        };
        let app = create_router(state);
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        (port, db)
    }

    #[tokio::test]
    async fn test_api_calendar_cockpit_and_mcp_route_fixes() {
        let token = "test_secret_token_123";
        let (port, _db) = spawn_test_api(token).await;
        let base = format!("http://127.0.0.1:{}", port);
        let client = reqwest::Client::new();

        // 1. Auth guard check
        let unauth = client.get(format!("{base}/api/cockpit")).send().await.unwrap();
        assert_eq!(unauth.status(), reqwest::StatusCode::UNAUTHORIZED);

        // 2. Utwórz projekt z has_sprints + target_date
        let proj: serde_json::Value = client
            .post(format!("{base}/api/projects"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "name": "API Calendar Test",
                "has_sprints": true,
                "target_date": "2026-12-20"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let pid = proj["id"].as_str().unwrap().to_string();
        assert_eq!(proj["has_sprints"], true);
        assert_eq!(proj["target_date"], "2026-12-20");

        // 3. Kolumny i Zadanie + planowanie + ukończenie + przeniesienie (new_column_id alias)
        let cols: Vec<serde_json::Value> = client
            .get(format!("{base}/api/projects/{pid}/columns"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert!(!cols.is_empty());
        let done_col_id = cols.iter().find(|c| c["is_done"] == true).unwrap()["id"].as_str().unwrap().to_string();

        let task: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Zadanie do harmonogramu",
                "priority": "high",
                "scheduled_date": "2026-11-11"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let tid = task["id"].as_str().unwrap().to_string();
        assert_eq!(task["scheduled_date"], "2026-11-11");

        let moved: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/tasks/{tid}/move"))
            .bearer_auth(token)
            .json(&serde_json::json!({ "new_column_id": done_col_id }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(moved["column_id"], done_col_id);

        // 4. Naprawione trasy sprintów (unassign "none" + empty-body end_sprint)
        let sprint: serde_json::Value = client
            .post(format!("{base}/api/projects/{pid}/sprints"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "name": "Sprint 1",
                "start_date": "2026-11-09",
                "end_date": "2026-11-22"
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let sid = sprint["id"].as_str().unwrap().to_string();
        assert!(client.post(format!("{base}/api/projects/{pid}/sprints/{sid}/start")).bearer_auth(token).send().await.unwrap().status().is_success());
        assert!(client.post(format!("{base}/api/projects/{pid}/sprints/{sid}/tasks/{tid}")).bearer_auth(token).send().await.unwrap().status().is_success());
        assert!(client.post(format!("{base}/api/projects/{pid}/sprints/none/tasks/{tid}")).bearer_auth(token).send().await.unwrap().status().is_success());
        let end_res = client.post(format!("{base}/api/projects/{pid}/sprints/{sid}/end")).bearer_auth(token).send().await.unwrap();
        assert!(end_res.status().is_success());

        // 5. Wydarzenia kalendarza: przedział godzinowy + wielodniowe + short_id + tydzień + NVT
        let timed_ev: serde_json::Value = client
            .post(format!("{base}/api/calendar/events"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Wykład Rust",
                "event_date": "2026-11-11T10:15",
                "end_date": "2026-11-11T11:45",
                "event_type": "lecture",
                "location": "Sala B-4",
                "project_id": pid
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let ev_short = timed_ev["short_id"].as_str().unwrap().to_string();
        assert_eq!(timed_ev["all_day"], false);
        assert_eq!(timed_ev["location"], "Sala B-4");

        let multi_res = client
            .post(format!("{base}/api/calendar/events"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "title": "Warsztaty 4-dniowe",
                "event_date": "2026-11-08",
                "end_date": "2026-11-12",
                "project_id": pid
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(multi_res.status(), reqwest::StatusCode::CREATED);

        let week: Vec<serde_json::Value> = client
            .get(format!("{base}/api/calendar/week?week_start=2026-11-11&project_id={pid}"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(week.len(), 7);
        // Środa 2026-11-11 ma zadanie, wykład ORAZ wydarzenie wielodniowe!
        assert_eq!(week[2]["date"], "2026-11-11");
        assert_eq!(week[2]["events"].as_array().unwrap().len(), 2);
        assert_eq!(week[2]["tasks"].as_array().unwrap().len(), 1);

        // NVT parse z DB bindingiem (@event{short_id} + calendar{})
        let parsed: serde_json::Value = client
            .post(format!("{base}/api/nvt/parse"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "project_id": pid,
                "content": format!("Zajęcia: @event{{{ev_short}}}\ncalendar{{from=\"2026-11-01\", to=\"2026-11-30\"}}")
            }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let html = parsed["html"].as_str().unwrap();
        assert!(html.contains("Wykład Rust"));
        assert!(html.contains("Sala B-4"));
        assert!(html.contains("Warsztaty 4-dniowe"));
    }

    fn find_repo_root() -> std::path::PathBuf {
        let mut cur = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        loop {
            if cur.join("mcp-server").join("index.js").exists()
                || (cur.join("Cargo.toml").exists() && cur.join("crates").is_dir())
            {
                return cur.to_path_buf();
            }
            match cur.parent() {
                Some(parent) => cur = parent,
                None => return std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            }
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn test_mcp_server_stdio_end_to_end() {
        use std::io::Write;
        use std::process::{Command, Stdio};

        let mcp_script = find_repo_root()
            .join("mcp-server")
            .join("index.js");
        if !mcp_script.exists() {
            panic!("Missing mcp-server/index.js at {:?}", mcp_script);
        }

        let token = "mcp_e2e_token_999";
        let (port, _db) = spawn_test_api(token).await;

        tokio::task::spawn_blocking(move || {
            let mut child = Command::new("node")
                .arg(&mcp_script)
                .env("NOVEN_API_PORT", port.to_string())
                .env("NOVEN_API_TOKEN", token)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .expect("node must be available to run MCP server E2E test");

            let mut stdin = child.stdin.take().unwrap();
            let stdout = child.stdout.take().unwrap();
            let mut reader = std::io::BufReader::new(stdout);

            let send_rpc = |stdin: &mut std::process::ChildStdin,
                            reader: &mut std::io::BufReader<std::process::ChildStdout>,
                            req: serde_json::Value|
             -> serde_json::Value {
                writeln!(stdin, "{}", serde_json::to_string(&req).unwrap()).unwrap();
                stdin.flush().unwrap();
                let mut line = String::new();
                std::io::BufRead::read_line(reader, &mut line).unwrap();
                serde_json::from_str(&line).expect("Valid JSON-RPC response line")
            };

            // 1. Initialize & tools/list & resources/list
            let init_res = send_rpc(&mut stdin, &mut reader, serde_json::json!({
                "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}
            }));
            assert_eq!(init_res["result"]["serverInfo"]["name"], "noven-mcp");

            let list_res = send_rpc(&mut stdin, &mut reader, serde_json::json!({
                "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}
            }));
            let tools = list_res["result"]["tools"].as_array().unwrap();
            let tool_names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
            for required in [
                "noven_get_cockpit",
                "noven_get_week_schedule",
                "noven_list_events",
                "noven_get_event",
                "noven_create_event",
                "noven_update_event",
                "noven_delete_event",
                "noven_import_ics",
                "noven_schedule_task",
                "noven_complete_task",
                "noven_set_project_target_date",
                "noven_acquire_lock",
                "noven_release_lock",
            ] {
                assert!(tool_names.contains(&required), "Missing MCP tool: {required}");
            }

            // 2. Test resources/read (noven://nvt-syntax, noven://cockpit)
            let res_syntax = send_rpc(&mut stdin, &mut reader, serde_json::json!({
                "jsonrpc": "2.0", "id": 3, "method": "resources/read", "params": { "uri": "noven://nvt-syntax" }
            }));
            let syntax_txt = res_syntax["result"]["contents"][0]["text"].as_str().unwrap();
            assert!(syntax_txt.contains("@event{") && syntax_txt.contains("calendar{"));

            // 3. Create project -> columns -> tasks (create, move, schedule, complete) -> events -> cockpit -> NVT -> delete
            let call_tool = |stdin: &mut std::process::ChildStdin,
                             reader: &mut std::io::BufReader<std::process::ChildStdout>,
                             id: i64,
                             name: &str,
                             args: serde_json::Value|
             -> serde_json::Value {
                let resp = send_rpc(stdin, reader, serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "tools/call",
                    "params": { "name": name, "arguments": args }
                }));
                assert_eq!(resp["result"]["isError"], false, "Tool {name} returned error: {resp}");
                let text = resp["result"]["content"][0]["text"].as_str().unwrap();
                serde_json::from_str(text).unwrap()
            };

            let status = call_tool(&mut stdin, &mut reader, 8, "noven_get_status", serde_json::json!({}));
            assert_eq!(status["status"], "running");

            let schema = call_tool(&mut stdin, &mut reader, 9, "noven_inspect_schema", serde_json::json!({}));
            assert!(schema.get("calendar_events").is_some());

            let proj = call_tool(&mut stdin, &mut reader, 10, "noven_create_project", serde_json::json!({
                "name": "MCP E2E Project",
                "has_sprints": true
            }));
            let pid = proj["id"].as_str().unwrap().to_string();

            let proj_dl = call_tool(&mut stdin, &mut reader, 101, "noven_set_project_target_date", serde_json::json!({
                "project_id": pid,
                "target_date": "2026-12-31"
            }));
            assert_eq!(proj_dl["target_date"], "2026-12-31");

            let cols = call_tool(&mut stdin, &mut reader, 102, "noven_list_columns", serde_json::json!({
                "project_id": pid
            }));
            let done_col_id = cols.as_array().unwrap().iter().find(|c| c["is_done"] == true).unwrap()["id"].as_str().unwrap().to_string();

            let task = call_tool(&mut stdin, &mut reader, 103, "noven_create_task", serde_json::json!({
                "project_id": pid,
                "title": "Zadanie MCP Plan Tygodnia",
                "priority": "high",
                "scheduled_date": "2026-11-12"
            }));
            let tid = task["id"].as_str().unwrap().to_string();
            assert_eq!(task["scheduled_date"], "2026-11-12");

            let moved_t = call_tool(&mut stdin, &mut reader, 104, "noven_move_task", serde_json::json!({
                "project_id": pid,
                "task_id": tid,
                "new_column_id": done_col_id
            }));
            assert_eq!(moved_t["column_id"], done_col_id);

            let sched_t = call_tool(&mut stdin, &mut reader, 105, "noven_schedule_task", serde_json::json!({
                "project_id": pid,
                "task_id": tid,
                "scheduled_date": "2026-11-13"
            }));
            assert_eq!(sched_t["scheduled_date"], "2026-11-13");

            let toggled_t = call_tool(&mut stdin, &mut reader, 106, "noven_complete_task", serde_json::json!({
                "project_id": pid,
                "task_id": tid
            }));
            assert!(toggled_t["id"] == tid);

            let ev = call_tool(&mut stdin, &mut reader, 11, "noven_create_event", serde_json::json!({
                "title": "Konsultacje MCP",
                "event_date": "2026-11-12T14:00",
                "end_date": "2026-11-12T15:30",
                "event_type": "meeting",
                "location": "Online Teams",
                "project_id": pid
            }));
            let short_id = ev["short_id"].as_str().unwrap().to_string();
            assert_eq!(ev["location"], "Online Teams");

            let fetched = call_tool(&mut stdin, &mut reader, 12, "noven_get_event", serde_json::json!({
                "event_query": short_id
            }));
            assert_eq!(fetched["id"], ev["id"]);

            let updated = call_tool(&mut stdin, &mut reader, 13, "noven_update_event", serde_json::json!({
                "event_id": ev["short_id"],
                "end_date": "2026-11-13T16:00"
            }));
            assert_eq!(updated["end_date"], "2026-11-13T16:00");

            let ev_list = call_tool(&mut stdin, &mut reader, 131, "noven_list_events", serde_json::json!({
                "start_date": "2026-11-10",
                "end_date": "2026-11-15",
                "project_id": pid
            }));
            assert_eq!(ev_list.as_array().unwrap().len(), 1);

            let week = call_tool(&mut stdin, &mut reader, 14, "noven_get_week_schedule", serde_json::json!({
                "week_start": "2026-11-12",
                "project_id": pid
            }));
            assert_eq!(week.as_array().unwrap().len(), 7);
            assert_eq!(week[3]["events"].as_array().unwrap().len(), 1);
            assert_eq!(week[4]["events"].as_array().unwrap().len(), 1);
            assert_eq!(week[4]["tasks"].as_array().unwrap().len(), 1);

            let cockpit = call_tool(&mut stdin, &mut reader, 15, "noven_get_cockpit", serde_json::json!({}));
            assert!(cockpit["projects"].as_array().unwrap().iter().any(|p| p["id"] == pid));

            let ics_res = call_tool(&mut stdin, &mut reader, 151, "noven_import_ics", serde_json::json!({
                "project_id": pid,
                "ics_content": "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:ICS MCP Check\r\nLOCATION:Sala 9\r\nDTSTART:20261114T090000\r\nDTEND:20261114T103000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
            }));
            assert_eq!(ics_res["imported_count"], 1);

            let note = call_tool(&mut stdin, &mut reader, 152, "noven_create_note", serde_json::json!({
                "project_id": pid,
                "title": "Plan MCP",
                "content": format!("Notatka: @event{{{}}}\ncalendar{{from=\"2026-11-01\", to=\"2026-11-30\"}}", short_id)
            }));
            assert_eq!(note["title"], "Plan MCP");

            let nvt = call_tool(&mut stdin, &mut reader, 16, "noven_parse_nvt", serde_json::json!({
                "project_id": pid,
                "content": format!("Notatka z @event{{{}}}\ncalendar{{from=\"2026-11-01\", to=\"2026-11-30\"}}", ev["short_id"].as_str().unwrap())
            }));
            let nvt_html = nvt["html"].as_str().unwrap();
            assert!(nvt_html.contains("Konsultacje MCP"));
            assert!(nvt_html.contains("ICS MCP Check"));

            let del = call_tool(&mut stdin, &mut reader, 17, "noven_delete_event", serde_json::json!({
                "event_id": ev["id"]
            }));
            assert_eq!(del["success"], true);

            drop(stdin);
            let _ = child.wait();
        }).await.unwrap();
    }
}
