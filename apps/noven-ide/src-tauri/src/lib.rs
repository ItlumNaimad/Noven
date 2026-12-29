pub mod api_server;
pub mod bridge;
pub mod cli;
pub mod crash_log;
pub mod dap;
pub mod diff_locks;
pub mod extensions;
pub mod fs_git;
pub mod git_actions;
pub mod lsp;
pub mod marketplace;
pub mod nvt_live;
pub mod photo_bridge;
pub mod pty;
pub mod search;
pub mod themes_fs;
pub mod toolchains;

pub use nvt_live::NvtPreviewResult;

use bridge::{
    ActiveThemeResponse, FlushOutboxResult, IdeBridgeState, MutationBridgeResult, MutationRequest,
    ProjectContextBridgeResult, SyncConflictRecord, SyncStatusState, ThemeDescriptor,
};
use cli::LaunchContext;
use dap::{
    DapBreakpoint, DapBridge, DapOutputEvent, DapSessionConfig, DapSessionInfo, DapStateSnapshot,
    DapStepAction,
};
use diff_locks::ThreeWayDiffResult;
use fs_git::{
    DiscoveredProject, TodoNovenItem, WorkspaceGitStatus, WorkspaceTreeNode, WorkspaceWriteResult,
};
use lsp::{LspDiagnostic, LspDiagnosticsEvent, LspSessionConfig, LspSessionInfo, LspSupervisor};
use noven_core::{locks, outbox, paths, source::Source, LockEntry, Project};
use pty::{PtyManager, PtyOutputEvent};
use toolchains::{
    CmakeCompileCommandsResult, ScaffoldStarterResult, Tier1PackDefinition, Tier1PackStatus,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct IdeStatusResponse {
    pub app_name: String,
    pub identifier: String,
    pub version: String,
    pub source: String,
    pub active_locks_count: usize,
    pub nvt_core_ready: bool,
}

pub fn build_ide_status() -> IdeStatusResponse {
    let active_locks = locks::list_active_locks();
    IdeStatusResponse {
        app_name: "Noven IDE".to_string(),
        identifier: "app.noven.ide".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        source: Source::NovenIde.to_string(),
        active_locks_count: active_locks.len(),
        nvt_core_ready: true,
    }
}

pub fn render_nvt_preview_core(content: &str) -> NvtPreviewResult {
    nvt_live::render_nvt_preview_with_context(content, None, None)
}

pub fn check_ide_resource_lock(resource: &str) -> Option<LockEntry> {
    let ide_actor = Source::NovenIde.to_string();
    locks::is_resource_locked(resource, Some(&ide_actor))
}

fn discover_online_api_credentials() -> (u16, Option<String>) {
    let mut port: Option<u16> = None;
    let mut token: Option<String> = None;

    for dir in paths::get_noven_dirs() {
        if port.is_none() {
            if let Ok(raw) = fs::read_to_string(dir.join(".api_port")) {
                if let Ok(parsed) = raw.trim().parse::<u16>() {
                    if parsed > 0 {
                        port = Some(parsed);
                    }
                }
            }
        }
        if token.is_none() {
            if let Ok(raw) = fs::read_to_string(dir.join(".api_token")) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    token = Some(trimmed.to_string());
                }
            }
        }
    }

    (port.unwrap_or(bridge::DEFAULT_API_PORT), token)
}

async fn sync_lock_to_online_api(
    bridge: &IdeBridgeState,
    endpoint: &str,
    payload: serde_json::Value,
) {
    let (port, token) = discover_online_api_credentials();
    let url = format!("http://127.0.0.1:{port}{endpoint}");
    let mut req = bridge
        .http
        .post(&url)
        .header("X-Noven-Source", "noven_ide")
        .json(&payload);
    if let Some(ref tok) = token {
        req = req.bearer_auth(tok);
    }
    let _ = req.send().await;
}

pub mod commands {
    use super::*;

    #[tauri::command]
    pub fn get_ide_status() -> IdeStatusResponse {
        build_ide_status()
    }

    #[tauri::command]
    pub fn update_ide_active_workspace(
        workspace_path: Option<String>,
        active_file_path: Option<String>,
        project_id: Option<String>,
        state: State<'_, Arc<Mutex<api_server::IdeActiveWorkspaceState>>>,
    ) {
        api_server::update_active_workspace_state(
            state.inner(),
            workspace_path,
            active_file_path,
            project_id,
        );
    }

    #[tauri::command]
    pub fn get_launch_context(bridge: State<'_, Arc<IdeBridgeState>>) -> LaunchContext {
        bridge
            .launch_context
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    #[tauri::command]
    pub fn parse_nvt_preview(
        content: String,
        project_id: Option<String>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> NvtPreviewResult {
        let cached = bridge.cached_context.lock().ok().and_then(|g| g.clone());
        nvt_live::render_nvt_preview_with_context(&content, project_id.as_deref(), cached.as_ref())
    }

    #[tauri::command]
    pub fn list_active_locks() -> Vec<LockEntry> {
        locks::list_active_locks()
    }

    #[tauri::command]
    pub fn check_resource_lock(resource: String) -> Option<LockEntry> {
        check_ide_resource_lock(&resource)
    }

    #[tauri::command]
    pub async fn acquire_ide_lock(
        resource: String,
        ttl_seconds: Option<u64>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<LockEntry, String> {
        let entry = diff_locks::acquire_ide_lock_impl(&resource, ttl_seconds)?;
        sync_lock_to_online_api(
            bridge.inner().as_ref(),
            "/api/locks",
            serde_json::json!({
                "resource": entry.resource,
                "locked_by": "noven_ide",
                "ttl_seconds": ttl_seconds,
                "force": true,
            }),
        )
        .await;
        Ok(entry)
    }

    #[tauri::command]
    pub async fn release_ide_lock(
        resource: String,
        force: Option<bool>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<bool, String> {
        let force_flag = force.unwrap_or(false);
        let released = diff_locks::release_ide_lock_impl(&resource, force_flag)?;
        sync_lock_to_online_api(
            bridge.inner().as_ref(),
            "/api/locks/release",
            serde_json::json!({
                "resource": resource,
                "locked_by": "noven_ide",
                "force": force_flag,
            }),
        )
        .await;
        Ok(released)
    }

    #[tauri::command]
    pub fn compute_three_way_diff(
        base: String,
        sqlite_truth: String,
        disk_agent: String,
    ) -> ThreeWayDiffResult {
        diff_locks::compute_three_way_diff_impl(&base, &sqlite_truth, &disk_agent)
    }

    #[tauri::command]
    pub fn get_sync_state(
        project_id: Option<String>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> SyncStatusState {
        let resolved_pid = project_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                bridge
                    .cached_context
                    .lock()
                    .ok()
                    .and_then(|g| g.as_ref().map(|c| c.project.id.clone()))
            });

        let mut snapshot = bridge
            .sync_state
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();

        if let Some(ref pid) = resolved_pid {
            let outbox_path = bridge.outbox_file_path_for(pid);
            snapshot.outbox_count = outbox::read_pending_mutations_from_path(&outbox_path)
                .map(|v| v.len())
                .unwrap_or(0);
            snapshot.conflict_count = bridge.list_persisted_conflicts_impl(pid).len();
        }

        snapshot
    }

    #[tauri::command]
    pub async fn fetch_project_context(
        project_id: Option<String>,
        workspace_path: Option<String>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<ProjectContextBridgeResult, String> {
        bridge
            .fetch_project_context_impl(project_id, workspace_path)
            .await
    }

    #[tauri::command]
    pub async fn list_projects_bridge(
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<Vec<Project>, String> {
        bridge.list_projects_impl().await
    }

    #[tauri::command]
    pub async fn queue_or_send_mutation(
        request: MutationRequest,
        app: AppHandle,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<MutationBridgeResult, String> {
        let result = bridge.queue_or_send_mutation_impl(request).await?;
        let _ = app.emit("ide:sync-state", &result.sync);
        if let Some(ref conflict) = result.conflict {
            let _ = app.emit("ide:sync-conflict", conflict);
        }
        Ok(result)
    }

    #[tauri::command]
    pub async fn flush_outbox(
        project_id: String,
        app: AppHandle,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<FlushOutboxResult, String> {
        bridge.flush_outbox_impl(&project_id, Some(&app)).await
    }

    #[tauri::command]
    pub async fn start_noven_app_background(
        project_id: Option<String>,
        app: AppHandle,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<SyncStatusState, String> {
        let sync = bridge
            .start_noven_app_background_impl(project_id, Some(&app))
            .await?;
        bridge::start_ws_listener(app, Arc::clone(bridge.inner()));
        Ok(sync)
    }

    #[tauri::command]
    pub async fn open_in_noven_app(
        project_id: Option<String>,
        note_id: Option<String>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<(), String> {
        bridge.open_in_noven_app_impl(project_id, note_id).await
    }

    #[tauri::command]
    pub async fn connect_app_ws(
        app: AppHandle,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<bool, String> {
        bridge::start_ws_listener(app, Arc::clone(bridge.inner()));
        Ok(true)
    }

    #[tauri::command]
    pub fn list_persisted_conflicts(
        project_id: String,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<Vec<SyncConflictRecord>, String> {
        Ok(bridge.list_persisted_conflicts_impl(&project_id))
    }

    #[tauri::command]
    pub fn resolve_persisted_conflict(
        project_id: String,
        conflict_id: String,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<bool, String> {
        bridge.resolve_persisted_conflict_impl(&project_id, &conflict_id)
    }

    #[tauri::command]
    pub async fn list_themes_bridge(
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<Vec<ThemeDescriptor>, String> {
        bridge.list_themes_impl().await
    }

    #[tauri::command]
    pub async fn get_theme_bridge(
        slug: String,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<Option<serde_json::Value>, String> {
        match bridge.get_theme_impl(&slug).await {
            Ok(val) => Ok(Some(val)),
            Err(msg) if msg.contains("Nie znaleziono motywu") => Ok(None),
            Err(msg) => Err(msg),
        }
    }

    #[tauri::command]
    pub async fn set_active_theme_bridge(
        theme: String,
        accent_color: Option<String>,
        custom_theme_path: Option<String>,
        bridge: State<'_, Arc<IdeBridgeState>>,
    ) -> Result<ActiveThemeResponse, String> {
        bridge
            .set_active_theme_impl(theme, accent_color, custom_theme_path)
            .await
    }

    #[tauri::command]
    pub async fn list_workspace_tree(
        root_path: String,
        max_depth: Option<usize>,
    ) -> Result<Vec<WorkspaceTreeNode>, String> {
        tokio::task::spawn_blocking(move || {
            fs_git::list_workspace_tree_impl(&root_path, max_depth)
        })
        .await
        .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn list_directory_children(
        root_path: String,
        dir_path: String,
    ) -> Result<Vec<WorkspaceTreeNode>, String> {
        tokio::task::spawn_blocking(move || {
            fs_git::list_directory_children_impl(&root_path, &dir_path)
        })
        .await
        .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn read_workspace_file(path: String) -> Result<String, String> {
        tokio::task::spawn_blocking(move || fs_git::read_workspace_file_impl(&path))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn write_workspace_file(
        path: String,
        content: String,
        force_override: Option<bool>,
    ) -> Result<WorkspaceWriteResult, String> {
        let force = force_override.unwrap_or(false);
        tokio::task::spawn_blocking(move || {
            fs_git::write_workspace_file_impl(&path, &content, force)
        })
        .await
        .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn scan_todo_noven(root_path: String) -> Result<Vec<TodoNovenItem>, String> {
        tokio::task::spawn_blocking(move || fs_git::scan_todo_noven_impl(&root_path))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn get_workspace_git_status(root_path: String) -> Result<WorkspaceGitStatus, String> {
        tokio::task::spawn_blocking(move || fs_git::get_workspace_git_status_impl(&root_path))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn get_file_git_head_content(
        root_path: String,
        rel_path: String,
    ) -> Result<Option<String>, String> {
        tokio::task::spawn_blocking(move || {
            fs_git::get_file_git_head_content_impl(&root_path, rel_path)
        })
        .await
        .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn get_file_git_diff(
        root_path: String,
        rel_path: String,
    ) -> Result<String, String> {
        tokio::task::spawn_blocking(move || fs_git::get_file_git_diff_impl(&root_path, rel_path))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub async fn pick_workspace_folder() -> Result<Option<String>, String> {
        Ok(fs_git::pick_workspace_folder_async().await)
    }

    #[tauri::command]
    pub async fn pick_quick_file() -> Result<Option<String>, String> {
        Ok(fs_git::pick_quick_file_async().await)
    }

    #[tauri::command]
    pub async fn check_paths_exist(paths: Vec<String>) -> Result<Vec<String>, String> {
        tokio::task::spawn_blocking(move || fs_git::check_paths_exist_impl(paths))
            .await
            .map_err(|e| format!("Task join error: {e}"))
    }

    #[tauri::command]
    pub async fn discover_local_projects(
        extra_roots: Option<Vec<String>>,
    ) -> Result<Vec<DiscoveredProject>, String> {
        let roots = extra_roots.unwrap_or_default();
        tokio::task::spawn_blocking(move || fs_git::discover_local_projects_impl(roots))
            .await
            .map_err(|e| format!("Task join error: {e}"))
    }

    #[tauri::command]
    pub async fn pty_spawn(
        cwd: Option<String>,
        cols: u16,
        rows: u16,
        on_output: tauri::ipc::Channel<PtyOutputEvent>,
        pty: State<'_, Arc<PtyManager>>,
    ) -> Result<String, String> {
        let pty = Arc::clone(pty.inner());
        tokio::task::spawn_blocking(move || pty.spawn_session(cwd, cols, rows, on_output))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub fn pty_write(
        session_id: String,
        data: String,
        pty: State<'_, Arc<PtyManager>>,
    ) -> Result<(), String> {
        pty.write_session(&session_id, &data)
    }

    #[tauri::command]
    pub fn pty_resize(
        session_id: String,
        cols: u16,
        rows: u16,
        pty: State<'_, Arc<PtyManager>>,
    ) -> Result<(), String> {
        pty.resize_session(&session_id, cols, rows)
    }

    #[tauri::command]
    pub async fn pty_kill(
        session_id: String,
        pty: State<'_, Arc<PtyManager>>,
    ) -> Result<(), String> {
        let pty = Arc::clone(pty.inner());
        tokio::task::spawn_blocking(move || pty.kill_session(&session_id))
            .await
            .map_err(|e| format!("Task join error: {e}"))?
    }

    #[tauri::command]
    pub fn lsp_start_session(
        config: LspSessionConfig,
        app: AppHandle,
        supervisor: State<'_, Arc<LspSupervisor>>,
    ) -> Result<LspSessionInfo, String> {
        supervisor.start_session(config, Some(app))
    }

    #[tauri::command]
    pub fn lsp_stop_session(
        session_id: String,
        app: AppHandle,
        supervisor: State<'_, Arc<LspSupervisor>>,
    ) -> Result<bool, String> {
        Ok(supervisor.stop_session(&session_id, Some(&app)))
    }

    #[tauri::command]
    pub fn lsp_list_sessions(supervisor: State<'_, Arc<LspSupervisor>>) -> Vec<LspSessionInfo> {
        supervisor.list_sessions()
    }

    #[tauri::command]
    pub fn lsp_get_diagnostics(
        file_path: Option<String>,
        supervisor: State<'_, Arc<LspSupervisor>>,
    ) -> Vec<LspDiagnostic> {
        supervisor.get_diagnostics(file_path.as_deref())
    }

    #[tauri::command]
    pub fn lsp_publish_mock_diagnostics(
        session_id: String,
        uri: String,
        diagnostics: Vec<LspDiagnostic>,
        app: AppHandle,
        supervisor: State<'_, Arc<LspSupervisor>>,
    ) -> LspDiagnosticsEvent {
        supervisor.publish_mock_diagnostics(&session_id, &uri, diagnostics, Some(&app))
    }

    #[tauri::command]
    pub fn dap_start_session(
        config: DapSessionConfig,
        app: AppHandle,
        dap: State<'_, Arc<DapBridge>>,
    ) -> Result<DapSessionInfo, String> {
        dap.start_session(config, Some(app))
    }

    #[tauri::command]
    pub fn dap_stop_session(
        session_id: String,
        app: AppHandle,
        dap: State<'_, Arc<DapBridge>>,
    ) -> Result<bool, String> {
        Ok(dap.stop_session(&session_id, Some(&app)))
    }

    #[tauri::command]
    pub fn dap_list_sessions(dap: State<'_, Arc<DapBridge>>) -> Vec<DapSessionInfo> {
        dap.list_sessions()
    }

    #[tauri::command]
    pub fn dap_set_breakpoints(
        file_path: String,
        lines: Vec<u32>,
        app: AppHandle,
        dap: State<'_, Arc<DapBridge>>,
    ) -> Vec<DapBreakpoint> {
        dap.set_breakpoints(&file_path, lines, Some(&app))
    }

    #[tauri::command]
    pub fn dap_step_action(
        session_id: Option<String>,
        action: DapStepAction,
        app: AppHandle,
        dap: State<'_, Arc<DapBridge>>,
    ) -> Result<bool, String> {
        dap.step_action(session_id.as_deref(), action, Some(&app))
    }

    #[tauri::command]
    pub fn dap_get_state(dap: State<'_, Arc<DapBridge>>) -> DapStateSnapshot {
        dap.get_state()
    }

    #[tauri::command]
    pub fn dap_get_outputs(dap: State<'_, Arc<DapBridge>>) -> Vec<DapOutputEvent> {
        dap.get_outputs()
    }

    #[tauri::command]
    pub fn dap_apply_mock_state(
        snapshot: DapStateSnapshot,
        app: AppHandle,
        dap: State<'_, Arc<DapBridge>>,
    ) -> DapStateSnapshot {
        dap.apply_mock_state(snapshot, Some(&app))
    }

    #[tauri::command]
    pub fn list_tier1_packs() -> Vec<Tier1PackDefinition> {
        toolchains::tier1_pack_registry()
    }

    #[tauri::command]
    pub async fn detect_tier1_toolchains() -> Vec<Tier1PackStatus> {
        tokio::task::spawn_blocking(toolchains::detect_tier1_toolchains_impl)
            .await
            .unwrap_or_default()
    }

    #[tauri::command]
    pub async fn generate_cmake_compile_commands(
        project_dir: String,
        build_dir: Option<String>,
        generator: Option<String>,
    ) -> CmakeCompileCommandsResult {
        tokio::task::spawn_blocking(move || {
            toolchains::generate_cmake_compile_commands_impl(
                &project_dir,
                build_dir.as_deref(),
                generator.as_deref(),
            )
        })
        .await
        .unwrap_or_else(|e| CmakeCompileCommandsResult {
            ok: false,
            command_line: "cmake".to_string(),
            args: Vec::new(),
            compile_commands_path: String::new(),
            stdout: String::new(),
            stderr: String::new(),
            error: Some(format!("Task join error: {e}")),
        })
    }

    #[tauri::command]
    pub fn scaffold_tier1_starter(
        template_id: String,
        target_dir: String,
        project_name: Option<String>,
    ) -> Result<ScaffoldStarterResult, String> {
        toolchains::scaffold_tier1_starter_impl(
            &template_id,
            &target_dir,
            project_name.as_deref(),
        )
    }
}

pub fn run() {
    crash_log::install_panic_hook();

    let args: Vec<String> = std::env::args().collect();
    let initial_launch = cli::parse_cli_args(&args);
    let bridge_state = Arc::new(IdeBridgeState::new(initial_launch));
    let setup_bridge = Arc::clone(&bridge_state);
    let api_bridge = Arc::clone(&bridge_state);
    let active_workspace_state = Arc::new(Mutex::new(api_server::IdeActiveWorkspaceState::default()));
    let api_active_workspace = Arc::clone(&active_workspace_state);
    let pty_manager = Arc::new(PtyManager::new());
    let lsp_supervisor = Arc::new(LspSupervisor::new());
    let api_lsp = Arc::clone(&lsp_supervisor);
    let dap_bridge = Arc::new(DapBridge::new());
    let marketplace_state = Arc::new(marketplace::MarketplaceState::new());
    let extension_sandbox_state = extensions::ExtensionSandboxState::new();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let parsed = cli::parse_cli_args(&argv);
            if parsed.initial_mode != "welcome" {
                let bridge = app.state::<Arc<IdeBridgeState>>();
                let mut guard = bridge
                    .launch_context
                    .lock()
                    .unwrap_or_else(|e| e.into_inner());
                *guard = parsed.clone();
            }
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().into_values().next())
            {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let _ = app.emit("ide:cli-open", &parsed);
        }))
        .manage(bridge_state)
        .manage(active_workspace_state)
        .manage(pty_manager)
        .manage(lsp_supervisor)
        .manage(dap_bridge)
        .manage(marketplace_state)
        .manage(extension_sandbox_state)
        .setup(move |app| {
            let app_handle = app.handle().clone();
            bridge::start_ws_listener(app_handle.clone(), Arc::clone(&setup_bridge));
            tauri::async_runtime::spawn(async move {
                if let Err(err) = api_server::start_ide_api_server(
                    Some(app_handle),
                    api_active_workspace,
                    api_bridge,
                    api_lsp,
                )
                .await
                {
                    eprintln!("[Noven IDE API] Failed to start HTTP bridge: {err}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_ide_status,
            commands::update_ide_active_workspace,
            commands::get_launch_context,
            commands::parse_nvt_preview,
            commands::list_active_locks,
            commands::check_resource_lock,
            commands::acquire_ide_lock,
            commands::release_ide_lock,
            commands::compute_three_way_diff,
            commands::get_sync_state,
            commands::fetch_project_context,
            commands::list_projects_bridge,
            commands::queue_or_send_mutation,
            commands::flush_outbox,
            commands::start_noven_app_background,
            commands::open_in_noven_app,
            commands::connect_app_ws,
            commands::list_persisted_conflicts,
            commands::resolve_persisted_conflict,
            commands::list_themes_bridge,
            commands::get_theme_bridge,
            commands::set_active_theme_bridge,
            commands::list_workspace_tree,
            commands::list_directory_children,
            commands::read_workspace_file,
            commands::write_workspace_file,
            commands::scan_todo_noven,
            commands::get_workspace_git_status,
            commands::get_file_git_head_content,
            commands::get_file_git_diff,
            commands::pick_workspace_folder,
            commands::pick_quick_file,
            commands::check_paths_exist,
            commands::discover_local_projects,
            fs_git::create_workspace_project,
            commands::pty_spawn,
            commands::pty_write,
            commands::pty_resize,
            commands::pty_kill,
            commands::lsp_start_session,
            commands::lsp_stop_session,
            commands::lsp_list_sessions,
            commands::lsp_get_diagnostics,
            commands::lsp_publish_mock_diagnostics,
            commands::dap_start_session,
            commands::dap_stop_session,
            commands::dap_list_sessions,
            commands::dap_set_breakpoints,
            commands::dap_step_action,
            commands::dap_get_state,
            commands::dap_get_outputs,
            commands::dap_apply_mock_state,
            commands::list_tier1_packs,
            commands::detect_tier1_toolchains,
            commands::generate_cmake_compile_commands,
            commands::scaffold_tier1_starter,
            search::search_workspace_files,
            git_actions::git_list_changes,
            git_actions::git_stage_file,
            git_actions::git_unstage_file,
            git_actions::git_commit_staged,
            git_actions::git_discard_file,
            git_actions::git_init_repo,
            marketplace::marketplace_search,
            marketplace::marketplace_import_vsix,
            marketplace::marketplace_list_installed,
            marketplace::marketplace_sync_remote,
            marketplace::marketplace_install_package,
            themes_fs::themes_list_local,
            themes_fs::themes_save_local,
            themes_fs::themes_delete_local,
            extensions::ext_register_manifest,
            extensions::ext_list_extensions,
            extensions::ext_set_permission,
            extensions::ext_check_permission,
            photo_bridge::launch_noven_photo,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Noven IDE tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_get_ide_status_uses_noven_ide_source() {
        let _guard = crate::diff_locks::shared_locks_env_mutex().lock().unwrap();
        let status = build_ide_status();
        assert_eq!(status.app_name, "Noven IDE");
        assert_eq!(status.identifier, "app.noven.ide");
        assert_eq!(status.source, "noven_ide");
        assert!(status.nvt_core_ready);
    }

    #[test]
    fn test_parse_nvt_preview_without_database() {
        let sample = "# Architektura IDE\n+[ ] Zadanie testowe\nkanban{group=\"ide\"}\nnote{info}\nTreść\nnote{end}\n";
        let preview = render_nvt_preview_core(sample);
        assert!(preview.html.contains("Architektura IDE"));
        assert!(preview.html.contains("nvt-checkbox"));
        assert!(preview.node_count >= 4);
        assert!(preview.task_count >= 1);
        assert!(preview.directive_count >= 1);
    }

    #[test]
    fn test_check_resource_lock_with_temp_locks_dir() {
        let _guard = crate::diff_locks::shared_locks_env_mutex().lock().unwrap();
        let temp_dir =
            std::env::temp_dir().join(format!("noven_ide_locks_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        let prev_env = std::env::var_os("NOVEN_LOCKS_DIR");
        std::env::set_var("NOVEN_LOCKS_DIR", &temp_dir);

        locks::acquire_lock("apps/noven-ide/src/", "kimi", Some(3600), true).unwrap();
        let lock = check_ide_resource_lock("apps/noven-ide/src/App.tsx");
        assert!(lock.is_some());
        assert_eq!(lock.unwrap().locked_by, "kimi");

        locks::acquire_lock("notes/ide.nvt", "noven_ide", Some(3600), true).unwrap();
        let own_lock = check_ide_resource_lock("notes/ide.nvt");
        assert!(own_lock.is_none());

        if let Some(prev) = prev_env {
            std::env::set_var("NOVEN_LOCKS_DIR", prev);
        } else {
            std::env::remove_var("NOVEN_LOCKS_DIR");
        }
        let _ = fs::remove_dir_all(&temp_dir);
    }
}
