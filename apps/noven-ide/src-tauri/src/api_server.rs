use crate::bridge::{IdeBridgeState, SyncStatusState};
use crate::fs_git::{self, DiscoveredProject, WorkspaceTreeNode};
use crate::git_actions::{self, GitChangesSummary};
use crate::lsp::{LspDiagnostic, LspSessionInfo, LspSupervisor};
use crate::search::{self, WorkspaceSearchResult};
use axum::{
    extract::{Query, Request, State},
    http::{
        header::{AUTHORIZATION, CONTENT_TYPE},
        HeaderValue, Method, StatusCode,
    },
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::Utc;
use noven_core::{locks, paths, source::Source};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};
use tokio::net::TcpListener;
use tower_http::cors::CorsLayer;
use uuid::Uuid;

pub const DEFAULT_IDE_API_PORT: u16 = 48902;
pub const IDE_API_PORT_FILE: &str = ".ide_api_port";
pub const IDE_API_TOKEN_FILE: &str = ".ide_api_token";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct IdeActiveWorkspaceState {
    pub workspace_path: Option<String>,
    pub active_file_path: Option<String>,
    pub project_id: Option<String>,
    pub updated_at: String,
}

#[derive(Clone)]
pub struct IdeApiState {
    pub token: String,
    pub port: u16,
    pub app_handle: Option<AppHandle>,
    pub active_workspace: Arc<Mutex<IdeActiveWorkspaceState>>,
    pub bridge: Arc<IdeBridgeState>,
    pub lsp: Arc<LspSupervisor>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IdeApiStatusResponse {
    pub app_name: String,
    pub identifier: String,
    pub version: String,
    pub source: String,
    pub api_port: u16,
    pub active_workspace: IdeActiveWorkspaceState,
    pub sync: SyncStatusState,
    pub active_locks_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TreeQuery {
    pub path: String,
    #[serde(default)]
    pub root: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeResponse {
    pub path: String,
    pub root: String,
    pub nodes: Vec<WorkspaceTreeNode>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchRequest {
    pub root: String,
    pub query: String,
    #[serde(default)]
    pub case_sensitive: Option<bool>,
    #[serde(default)]
    pub whole_word: Option<bool>,
    #[serde(default)]
    pub extension_filter: Option<String>,
    #[serde(default)]
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct DiagnosticsQuery {
    #[serde(default)]
    pub file_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticsResponse {
    pub sessions: Vec<LspSessionInfo>,
    pub diagnostics: Vec<LspDiagnostic>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GitChangesQuery {
    pub root: String,
}

#[derive(Debug, Clone, Deserialize, Default)]
pub struct DiscoverProjectsQuery {
    #[serde(default)]
    pub extra_roots: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OpenTargetRequest {
    pub path: String,
    #[serde(default)]
    pub line: Option<u32>,
    #[serde(default)]
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OpenTargetResponse {
    pub ok: bool,
    pub path: String,
    pub line: Option<u32>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IdeMcpOpenEvent {
    pub path: String,
    pub line: Option<u32>,
    pub project_id: Option<String>,
}

fn api_error(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(serde_json::json!({ "error": message.into() }))).into_response()
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn get_or_create_ide_api_token_in_dirs(dirs: &[PathBuf]) -> String {
    for dir in dirs {
        let token_path = dir.join(IDE_API_TOKEN_FILE);
        if let Ok(raw) = fs::read_to_string(&token_path) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                for target_dir in dirs {
                    fs::create_dir_all(target_dir).ok();
                    let target_path = target_dir.join(IDE_API_TOKEN_FILE);
                    if !target_path.exists() {
                        fs::write(&target_path, trimmed).ok();
                    }
                }
                return trimmed.to_string();
            }
        }
    }

    let new_token = format!("noven_ide_{}", Uuid::new_v4().simple());
    for dir in dirs {
        fs::create_dir_all(dir).ok();
        let path = dir.join(IDE_API_TOKEN_FILE);
        fs::write(&path, &new_token).ok();
    }

    new_token
}

pub fn get_or_create_ide_api_token() -> String {
    let dirs = paths::get_noven_dirs();
    get_or_create_ide_api_token_in_dirs(&dirs)
}

pub fn save_ide_api_port_in_dirs(dirs: &[PathBuf], port: u16) {
    for dir in dirs {
        fs::create_dir_all(dir).ok();
        let path = dir.join(IDE_API_PORT_FILE);
        fs::write(&path, port.to_string()).ok();
    }
}

pub fn save_ide_api_port(port: u16) {
    let dirs = paths::get_noven_dirs();
    save_ide_api_port_in_dirs(&dirs, port);
}

pub async fn require_ide_auth(
    State(state): State<IdeApiState>,
    req: Request,
    next: Next,
) -> Response {
    if let Some(auth_header) = req.headers().get(AUTHORIZATION) {
        if let Ok(auth_str) = auth_header.to_str() {
            if let Some(token) = auth_str.strip_prefix("Bearer ") {
                if constant_time_eq(token.as_bytes(), state.token.as_bytes()) {
                    return next.run(req).await;
                }
            }
        }
    }
    api_error(StatusCode::UNAUTHORIZED, "Unauthorized")
}

fn build_cors_layer() -> CorsLayer {
    let allowed_origins = [
        HeaderValue::from_static("tauri://localhost"),
        HeaderValue::from_static("http://tauri.localhost"),
        HeaderValue::from_static("https://tauri.localhost"),
        HeaderValue::from_static("http://localhost:1420"),
        HeaderValue::from_static("http://127.0.0.1:1420"),
        HeaderValue::from_static("http://localhost:5173"),
        HeaderValue::from_static("http://127.0.0.1:5173"),
        HeaderValue::from_static("http://localhost:5174"),
        HeaderValue::from_static("http://127.0.0.1:5174"),
    ];

    CorsLayer::new()
        .allow_origin(allowed_origins)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::PATCH,
            Method::OPTIONS,
        ])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE])
}

async fn get_status(State(state): State<IdeApiState>) -> Json<IdeApiStatusResponse> {
    let active_workspace = state
        .active_workspace
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let sync = state
        .bridge
        .sync_state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    let active_locks_count = locks::list_active_locks().len();

    Json(IdeApiStatusResponse {
        app_name: "Noven IDE".to_string(),
        identifier: "app.noven.ide".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        source: Source::NovenIde.to_string(),
        api_port: state.port,
        active_workspace,
        sync,
        active_locks_count,
    })
}

async fn get_workspace_tree(Query(query): Query<TreeQuery>) -> Response {
    let target_dir = query.path.trim().to_string();
    if target_dir.is_empty() {
        return api_error(StatusCode::BAD_REQUEST, "Query parameter 'path' must not be empty");
    }
    let root_dir = query
        .root
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&target_dir)
        .to_string();

    let dir_for_task = target_dir.clone();
    let root_for_task = root_dir.clone();
    let res = tokio::task::spawn_blocking(move || {
        fs_git::list_directory_children_impl(&root_for_task, &dir_for_task)
    })
    .await;

    match res {
        Ok(Ok(nodes)) => Json(TreeResponse {
            path: target_dir,
            root: root_dir,
            nodes,
        })
        .into_response(),
        Ok(Err(err)) => api_error(StatusCode::BAD_REQUEST, err),
        Err(err) => api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {err}"),
        ),
    }
}

async fn post_workspace_search(Json(req): Json<SearchRequest>) -> Response {
    let root = req.root.trim().to_string();
    if root.is_empty() {
        return api_error(StatusCode::BAD_REQUEST, "Field 'root' must not be empty");
    }
    let query = req.query;
    let case_sensitive = req.case_sensitive.unwrap_or(false);
    let whole_word = req.whole_word.unwrap_or(false);
    let extension_filter = req.extension_filter;
    let max_results = req.max_results;

    let res = tokio::task::spawn_blocking(move || {
        search::search_workspace_files_impl(
            &root,
            &query,
            case_sensitive,
            whole_word,
            extension_filter.as_deref(),
            max_results,
        )
    })
    .await;

    match res {
        Ok(Ok(result)) => {
            let payload: WorkspaceSearchResult = result;
            Json(payload).into_response()
        }
        Ok(Err(err)) => api_error(StatusCode::BAD_REQUEST, err),
        Err(err) => api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {err}"),
        ),
    }
}

async fn get_workspace_diagnostics(
    State(state): State<IdeApiState>,
    Query(query): Query<DiagnosticsQuery>,
) -> Json<DiagnosticsResponse> {
    let sessions = state.lsp.list_sessions();
    let diagnostics = state.lsp.get_diagnostics(query.file_path.as_deref());
    Json(DiagnosticsResponse {
        sessions,
        diagnostics,
    })
}

async fn get_git_changes(Query(query): Query<GitChangesQuery>) -> Response {
    let root = query.root.trim().to_string();
    if root.is_empty() {
        return api_error(StatusCode::BAD_REQUEST, "Query parameter 'root' must not be empty");
    }

    let res = tokio::task::spawn_blocking(move || git_actions::git_list_changes_impl(&root)).await;

    match res {
        Ok(Ok(summary)) => {
            let payload: GitChangesSummary = summary;
            Json(payload).into_response()
        }
        Ok(Err(err)) => api_error(StatusCode::BAD_REQUEST, err),
        Err(err) => api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {err}"),
        ),
    }
}

async fn get_discover_projects(Query(query): Query<DiscoverProjectsQuery>) -> Response {
    let extra_roots: Vec<String> = query
        .extra_roots
        .unwrap_or_default()
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let res =
        tokio::task::spawn_blocking(move || fs_git::discover_local_projects_impl(extra_roots)).await;

    match res {
        Ok(projects) => {
            let payload: Vec<DiscoveredProject> = projects;
            Json(payload).into_response()
        }
        Err(err) => api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Task join error: {err}"),
        ),
    }
}

fn target_looks_like_dir(path_str: &str, line: Option<u32>) -> bool {
    if line.is_some() {
        return false;
    }
    let path = Path::new(path_str);
    if path.is_dir() {
        true
    } else if path.is_file() {
        false
    } else {
        path.extension().is_none()
    }
}

async fn post_ide_open(
    State(state): State<IdeApiState>,
    Json(req): Json<OpenTargetRequest>,
) -> Response {
    let target_path = req.path.trim().to_string();
    if target_path.is_empty() {
        return api_error(StatusCode::BAD_REQUEST, "Field 'path' must not be empty");
    }

    let is_dir = target_looks_like_dir(&target_path, req.line);
    let project_id = req
        .project_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    {
        let mut guard = state
            .bridge
            .launch_context
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        guard.project_id = project_id.clone();
        if is_dir {
            guard.workspace_path = Some(target_path.clone());
            guard.lite_path = None;
            guard.initial_mode = "full".to_string();
        } else {
            guard.lite_path = Some(target_path.clone());
            guard.initial_mode = "lite".to_string();
        }
    }

    if let Some(ref app) = state.app_handle {
        if let Some(window) = app
            .get_webview_window("main")
            .or_else(|| app.webview_windows().into_values().next())
        {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        let event = IdeMcpOpenEvent {
            path: target_path.clone(),
            line: req.line,
            project_id: project_id.clone(),
        };
        let _ = app.emit("ide:mcp-open", &event);
    }

    Json(OpenTargetResponse {
        ok: true,
        path: target_path,
        line: req.line,
        project_id,
    })
    .into_response()
}

pub fn update_active_workspace_state(
    state: &Arc<Mutex<IdeActiveWorkspaceState>>,
    workspace_path: Option<String>,
    active_file_path: Option<String>,
    project_id: Option<String>,
) -> IdeActiveWorkspaceState {
    let normalize = |opt: Option<String>| -> Option<String> {
        opt.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    };
    let mut guard = state.lock().unwrap_or_else(|e| e.into_inner());
    guard.workspace_path = normalize(workspace_path);
    guard.active_file_path = normalize(active_file_path);
    guard.project_id = normalize(project_id);
    guard.updated_at = Utc::now().to_rfc3339();
    guard.clone()
}

pub fn create_ide_router(state: IdeApiState) -> Router {
    Router::new()
        .route("/api/ide/status", get(get_status))
        .route("/api/ide/workspace/tree", get(get_workspace_tree))
        .route("/api/ide/workspace/search", post(post_workspace_search))
        .route("/api/ide/workspace/diagnostics", get(get_workspace_diagnostics))
        .route("/api/ide/git/changes", get(get_git_changes))
        .route("/api/ide/projects/discover", get(get_discover_projects))
        .route("/api/ide/open", post(post_ide_open))
        .route_layer(middleware::from_fn_with_state(
            state.clone(),
            require_ide_auth,
        ))
        .layer(build_cors_layer())
        .with_state(state)
}

pub async fn start_ide_api_server(
    app_handle: Option<AppHandle>,
    active_workspace: Arc<Mutex<IdeActiveWorkspaceState>>,
    bridge: Arc<IdeBridgeState>,
    lsp: Arc<LspSupervisor>,
) -> Result<u16, Box<dyn std::error::Error + Send + Sync>> {
    let token = get_or_create_ide_api_token();

    let bind_addr = format!("127.0.0.1:{DEFAULT_IDE_API_PORT}");
    let listener = match TcpListener::bind(&bind_addr).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind("127.0.0.1:0").await?,
    };

    let port = listener.local_addr()?.port();
    save_ide_api_port(port);

    let state = IdeApiState {
        token,
        port,
        app_handle,
        active_workspace,
        bridge,
        lsp,
    };

    let app = create_ide_router(state);

    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            eprintln!("[Noven IDE API] Server error: {err}");
        }
    });

    Ok(port)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli::LaunchContext;
    use crate::lsp::{LspDiagnosticSeverity, LspSessionConfig, LspTransport};
    use reqwest::Client;

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("noven_ide_api_{label}_{}", Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    async fn spawn_test_server(
        token: &str,
    ) -> (
        u16,
        Arc<Mutex<IdeActiveWorkspaceState>>,
        Arc<IdeBridgeState>,
        Arc<LspSupervisor>,
        tokio::task::JoinHandle<()>,
    ) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let active_workspace = Arc::new(Mutex::new(IdeActiveWorkspaceState::default()));
        let bridge = Arc::new(IdeBridgeState::new(LaunchContext::default()));
        let lsp = Arc::new(LspSupervisor::new());

        let state = IdeApiState {
            token: token.to_string(),
            port,
            app_handle: None,
            active_workspace: Arc::clone(&active_workspace),
            bridge: Arc::clone(&bridge),
            lsp: Arc::clone(&lsp),
        };

        let app = create_ide_router(state);
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        (port, active_workspace, bridge, lsp, handle)
    }

    #[test]
    fn test_token_and_port_persistence_in_isolated_dirs() {
        let dir1 = TempDirGuard::new("dir1");
        let dir2 = TempDirGuard::new("dir2");
        let dirs = vec![dir1.path().to_path_buf(), dir2.path().to_path_buf()];

        let generated = get_or_create_ide_api_token_in_dirs(&dirs);
        assert!(generated.starts_with("noven_ide_"));
        assert_eq!(
            fs::read_to_string(dir1.path().join(IDE_API_TOKEN_FILE)).unwrap(),
            generated
        );
        assert_eq!(
            fs::read_to_string(dir2.path().join(IDE_API_TOKEN_FILE)).unwrap(),
            generated
        );

        // Removing copy from dir2 and calling again must reuse token from dir1 and mirror it back.
        fs::remove_file(dir2.path().join(IDE_API_TOKEN_FILE)).unwrap();
        let reused = get_or_create_ide_api_token_in_dirs(&dirs);
        assert_eq!(reused, generated);
        assert_eq!(
            fs::read_to_string(dir2.path().join(IDE_API_TOKEN_FILE)).unwrap(),
            generated
        );

        save_ide_api_port_in_dirs(&dirs, 49123);
        assert_eq!(
            fs::read_to_string(dir1.path().join(IDE_API_PORT_FILE)).unwrap(),
            "49123"
        );
        assert_eq!(
            fs::read_to_string(dir2.path().join(IDE_API_PORT_FILE)).unwrap(),
            "49123"
        );
    }

    #[tokio::test]
    async fn test_ide_api_auth_rejects_missing_and_wrong_tokens() {
        let token = "noven_ide_test_secret";
        let (port, _ws, _bridge, _lsp, handle) = spawn_test_server(token).await;
        let client = Client::new();
        let base = format!("http://127.0.0.1:{port}");

        let no_auth = client
            .get(format!("{base}/api/ide/status"))
            .send()
            .await
            .unwrap();
        assert_eq!(no_auth.status(), reqwest::StatusCode::UNAUTHORIZED);

        let wrong_auth = client
            .get(format!("{base}/api/ide/status"))
            .bearer_auth("noven_ide_wrong_token")
            .send()
            .await
            .unwrap();
        assert_eq!(wrong_auth.status(), reqwest::StatusCode::UNAUTHORIZED);

        let wrong_open = client
            .post(format!("{base}/api/ide/open"))
            .bearer_auth("wrong")
            .json(&serde_json::json!({ "path": "foo.rs" }))
            .send()
            .await
            .unwrap();
        assert_eq!(wrong_open.status(), reqwest::StatusCode::UNAUTHORIZED);

        handle.abort();
    }

    #[tokio::test]
    async fn test_ide_api_endpoints_end_to_end() {
        let token = "noven_ide_e2e_token";
        let (port, active_ws, bridge, lsp, handle) = spawn_test_server(token).await;
        let client = Client::new();
        let base = format!("http://127.0.0.1:{port}");

        let workspace = TempDirGuard::new("workspace");
        let sub_dir = workspace.path().join("src");
        fs::create_dir_all(&sub_dir).unwrap();
        let file_path = sub_dir.join("main.rs");
        fs::write(&file_path, "fn main() {\n    println!(\"hello_mcp_bridge\");\n}\n").unwrap();
        let ws_str = workspace.path().to_string_lossy().replace('\\', "/");
        let file_str = file_path.to_string_lossy().replace('\\', "/");

        update_active_workspace_state(
            &active_ws,
            Some(ws_str.clone()),
            Some(file_str.clone()),
            Some("proj-99".to_string()),
        );

        // 1. GET /api/ide/status
        let status_resp = client
            .get(format!("{base}/api/ide/status"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(status_resp.status(), reqwest::StatusCode::OK);
        let status_json: IdeApiStatusResponse = status_resp.json().await.unwrap();
        assert_eq!(status_json.app_name, "Noven IDE");
        assert_eq!(status_json.identifier, "app.noven.ide");
        assert_eq!(status_json.source, "noven_ide");
        assert_eq!(status_json.api_port, port);
        assert_eq!(
            status_json.active_workspace.workspace_path.as_deref(),
            Some(ws_str.as_str())
        );
        assert_eq!(
            status_json.active_workspace.active_file_path.as_deref(),
            Some(file_str.as_str())
        );
        assert_eq!(
            status_json.active_workspace.project_id.as_deref(),
            Some("proj-99")
        );

        // 2. GET /api/ide/workspace/tree
        let tree_resp = client
            .get(format!("{base}/api/ide/workspace/tree"))
            .bearer_auth(token)
            .query(&[("path", ws_str.as_str())])
            .send()
            .await
            .unwrap();
        assert_eq!(tree_resp.status(), reqwest::StatusCode::OK);
        let tree_json: TreeResponse = tree_resp.json().await.unwrap();
        assert_eq!(tree_json.nodes.len(), 1);
        assert_eq!(tree_json.nodes[0].name, "src");
        assert!(tree_json.nodes[0].is_dir);

        // 3. POST /api/ide/workspace/search
        let search_resp = client
            .post(format!("{base}/api/ide/workspace/search"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "root": ws_str,
                "query": "hello_mcp_bridge",
                "extension_filter": "rs",
                "max_results": 10
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(search_resp.status(), reqwest::StatusCode::OK);
        let search_json: WorkspaceSearchResult = search_resp.json().await.unwrap();
        assert_eq!(search_json.hits.len(), 1);
        assert_eq!(search_json.hits[0].line, 2);
        assert_eq!(search_json.hits[0].rel_path, "src/main.rs");

        // 4. GET /api/ide/workspace/diagnostics
        let _ = lsp.start_session(
            LspSessionConfig {
                session_id: Some("sess-test".to_string()),
                language: "rust".to_string(),
                root_uri: None,
                transport: LspTransport::Tcp {
                    host: "127.0.0.1".to_string(),
                    port: 1,
                },
            },
            None,
        );
        lsp.publish_mock_diagnostics(
            "sess-test",
            &format!("file:///{file_str}"),
            vec![LspDiagnostic {
                uri: String::new(),
                file_path: String::new(),
                severity: LspDiagnosticSeverity::Warning,
                line: 2,
                col: 5,
                end_line: 2,
                end_col: 12,
                message: "sample warning".to_string(),
                source: Some("rustc".to_string()),
                code: None,
                session_id: None,
            }],
            None,
        );
        let diag_resp = client
            .get(format!("{base}/api/ide/workspace/diagnostics"))
            .bearer_auth(token)
            .send()
            .await
            .unwrap();
        assert_eq!(diag_resp.status(), reqwest::StatusCode::OK);
        let diag_json: DiagnosticsResponse = diag_resp.json().await.unwrap();
        assert_eq!(diag_json.sessions.len(), 1);
        assert_eq!(diag_json.diagnostics.len(), 1);
        assert_eq!(diag_json.diagnostics[0].message, "sample warning");
        let _ = lsp.stop_session("sess-test", None);

        // 5. GET /api/ide/git/changes
        let git_resp = client
            .get(format!("{base}/api/ide/git/changes"))
            .bearer_auth(token)
            .query(&[("root", ws_str.as_str())])
            .send()
            .await
            .unwrap();
        assert_eq!(git_resp.status(), reqwest::StatusCode::OK);
        let git_json: GitChangesSummary = git_resp.json().await.unwrap();
        assert!(!git_json.is_repo);

        // 6. POST /api/ide/open
        let open_resp = client
            .post(format!("{base}/api/ide/open"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "path": file_str,
                "line": 2,
                "project_id": "proj-99"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(open_resp.status(), reqwest::StatusCode::OK);
        let open_json: OpenTargetResponse = open_resp.json().await.unwrap();
        assert!(open_json.ok);
        assert_eq!(open_json.path, file_str);
        assert_eq!(open_json.line, Some(2));
        assert_eq!(open_json.project_id.as_deref(), Some("proj-99"));

        let launch_after = bridge.launch_context.lock().unwrap().clone();
        assert_eq!(launch_after.lite_path.as_deref(), Some(file_str.as_str()));
        assert_eq!(launch_after.project_id.as_deref(), Some("proj-99"));
        assert_eq!(launch_after.initial_mode, "lite");

        // Opening a directory switches launch_context to full mode.
        let open_dir_resp = client
            .post(format!("{base}/api/ide/open"))
            .bearer_auth(token)
            .json(&serde_json::json!({
                "path": ws_str,
                "project_id": "proj-100"
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(open_dir_resp.status(), reqwest::StatusCode::OK);
        let launch_dir = bridge.launch_context.lock().unwrap().clone();
        assert_eq!(launch_dir.workspace_path.as_deref(), Some(ws_str.as_str()));
        assert_eq!(launch_dir.lite_path, None);
        assert_eq!(launch_dir.project_id.as_deref(), Some("proj-100"));
        assert_eq!(launch_dir.initial_mode, "full");

        handle.abort();
    }
}
