use crate::cli::LaunchContext;
use chrono::Utc;
use futures_util::StreamExt;
use noven_core::locks;
use noven_core::outbox::{
    append_mutation_to_path, read_pending_mutations_from_path, remove_committed_mutations_from_path,
    OutboxMutation,
};
use noven_core::paths::{get_noven_dirs, primary_noven_dir};
use noven_core::settings::{load_settings_from_path, save_settings_to_path};
use noven_core::{OfflineDbReader, Project, ProjectContext};
use reqwest::{Client, Method, StatusCode};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio_tungstenite::{connect_async, tungstenite::Message as WsMessage};
use uuid::Uuid;

pub const DEFAULT_API_PORT: u16 = 48901;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SyncStatusState {
    /// `"online" | "offline" | "reconnecting"`
    pub status: String,
    pub outbox_count: usize,
    pub conflict_count: usize,
    pub api_port: Option<u16>,
    pub last_error: Option<String>,
}

impl Default for SyncStatusState {
    fn default() -> Self {
        Self {
            status: "offline".to_string(),
            outbox_count: 0,
            conflict_count: 0,
            api_port: None,
            last_error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectContextBridgeResult {
    pub project_id: Option<String>,
    pub context: Option<ProjectContext>,
    pub sync: SyncStatusState,
    pub conflicts: Vec<SyncConflictRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MutationRequest {
    pub project_id: String,
    pub op: String,
    pub method: String,
    pub endpoint: String,
    pub payload: serde_json::Value,
    #[serde(default)]
    pub base_updated_at: Option<String>,
    #[serde(default)]
    pub base_snapshot: Option<String>,
    #[serde(default, alias = "disk_agent")]
    pub disk_snapshot: Option<String>,
    #[serde(default, alias = "file_path")]
    pub resource_path: Option<String>,
    #[serde(default)]
    pub entity_type: Option<String>,
    #[serde(default)]
    pub entity_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncConflictRecord {
    pub conflict_id: String,
    pub project_id: String,
    pub mutation_id: String,
    pub entity_type: String,
    pub entity_id: String,
    #[serde(default)]
    pub resource_path: Option<String>,
    pub endpoint: String,
    pub method: String,
    #[serde(default)]
    pub base_updated_at: Option<String>,
    #[serde(default)]
    pub server_updated_at: Option<String>,
    pub base_snapshot: String,
    pub sqlite_truth: String,
    pub disk_agent: String,
    pub pending_payload: serde_json::Value,
    #[serde(default)]
    pub locked_by: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MutationBridgeResult {
    /// `"applied" | "queued" | "conflict"`
    pub status: String,
    pub replay: bool,
    #[serde(default)]
    pub response: Option<serde_json::Value>,
    pub sync: SyncStatusState,
    #[serde(default)]
    pub conflict: Option<SyncConflictRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlushOutboxResult {
    pub applied_count: usize,
    pub conflict_count: usize,
    pub remaining_count: usize,
    pub conflicts: Vec<SyncConflictRecord>,
    pub sync: SyncStatusState,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ThemeDescriptor {
    pub slug: String,
    pub path: String,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub author: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub variants: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ActiveThemeResponse {
    pub theme: String,
    #[serde(default)]
    pub accent_color: Option<String>,
    #[serde(default)]
    pub custom_theme_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct MutationSnapshotSidecar {
    #[serde(default)]
    base_snapshot: Option<String>,
    #[serde(default)]
    disk_snapshot: Option<String>,
    #[serde(default)]
    resource_path: Option<String>,
    #[serde(default)]
    entity_type: Option<String>,
    #[serde(default)]
    entity_id: Option<String>,
}

#[derive(Debug, Clone)]
struct ApiDiscovery {
    port: u16,
    token: Option<String>,
    #[allow(dead_code)]
    heartbeat_epoch: Option<u64>,
}

pub struct IdeBridgeState {
    pub ro_db: Mutex<Option<OfflineDbReader>>,
    pub cached_context: Mutex<Option<ProjectContext>>,
    pub sync_state: Mutex<SyncStatusState>,
    pub http: Client,
    pub ws_running: Mutex<bool>,
    pub launch_context: Mutex<LaunchContext>,
    #[cfg(test)]
    test_noven_dir: Option<PathBuf>,
}

impl Default for IdeBridgeState {
    fn default() -> Self {
        Self::new(LaunchContext::default())
    }
}

struct ConflictHydrationInput<'a> {
    discovery: &'a ApiDiscovery,
    project_id: &'a str,
    mutation_id: &'a str,
    method: &'a str,
    endpoint: &'a str,
    pending_payload: &'a serde_json::Value,
    base_updated_at: Option<String>,
    sidecar: MutationSnapshotSidecar,
}

impl IdeBridgeState {
    pub fn new(launch_context: LaunchContext) -> Self {
        let http = Client::builder()
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(8))
            .build()
            .unwrap_or_else(|_| Client::new());

        Self {
            ro_db: Mutex::new(None),
            cached_context: Mutex::new(None),
            sync_state: Mutex::new(SyncStatusState::default()),
            http,
            ws_running: Mutex::new(false),
            launch_context: Mutex::new(launch_context),
            #[cfg(test)]
            test_noven_dir: None,
        }
    }

    #[cfg(test)]
    pub(crate) fn with_test_noven_dir(launch_context: LaunchContext, dir: PathBuf) -> Self {
        let mut s = Self::new(launch_context);
        s.test_noven_dir = Some(dir);
        s
    }

    fn noven_dirs(&self) -> Vec<PathBuf> {
        #[cfg(test)]
        if let Some(ref dir) = self.test_noven_dir {
            return vec![dir.clone()];
        }
        get_noven_dirs()
    }

    fn primary_dir(&self) -> PathBuf {
        #[cfg(test)]
        if let Some(ref dir) = self.test_noven_dir {
            return dir.clone();
        }
        primary_noven_dir()
    }

    pub fn close_offline_db_handle(&self) {
        let reader_opt = {
            let mut guard = self.ro_db.lock().unwrap_or_else(|e| e.into_inner());
            guard.take()
        };
        if let Some(reader) = reader_opt {
            let _ = reader.close();
        }
    }

    fn find_db_path(&self) -> Option<PathBuf> {
        for dir in self.noven_dirs() {
            let db_path = dir.join("data.db");
            let bak_path = dir.join("data.db.bak");
            if db_path.exists() || bak_path.exists() {
                return Some(db_path);
            }
        }
        None
    }

    fn open_ro_db_and_read<T, F>(&self, f: F) -> Result<Option<T>, String>
    where
        F: FnOnce(&OfflineDbReader) -> Result<T, String>,
    {
        self.close_offline_db_handle();
        let Some(db_path) = self.find_db_path() else {
            return Ok(None);
        };
        let reader = OfflineDbReader::open_at(&db_path)
            .map_err(|e| format!("Nie udało się otworzyć bazy offline (RO): {e}"))?;

        {
            let mut guard = self.ro_db.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(reader);
        }

        let result = {
            let guard = self.ro_db.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(ref r) = *guard {
                f(r)
            } else {
                Err("Uchwyt RO-DB został zamknięty przed odczytem".to_string())
            }
        };

        self.close_offline_db_handle();
        result.map(Some)
    }

    fn discover_api(&self) -> ApiDiscovery {
        let dirs = self.noven_dirs();
        let mut port = None;
        let mut token = None;
        let mut heartbeat_epoch = None;

        for dir in &dirs {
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
            if heartbeat_epoch.is_none() {
                if let Ok(raw) = fs::read_to_string(dir.join(".api_heartbeat")) {
                    if let Ok(ts) = raw.trim().parse::<u64>() {
                        heartbeat_epoch = Some(ts);
                    }
                }
            }
        }

        ApiDiscovery {
            port: port.unwrap_or(DEFAULT_API_PORT),
            token,
            heartbeat_epoch,
        }
    }

    pub fn sanitize_project_id(project_id: &str) -> String {
        let cleaned: String = project_id
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        if cleaned.is_empty() {
            "default".to_string()
        } else {
            cleaned
        }
    }

    pub fn outbox_file_path_for(&self, project_id: &str) -> PathBuf {
        self.primary_dir()
            .join("ide_outbox")
            .join(format!("{}.jsonl", Self::sanitize_project_id(project_id)))
    }

    fn snapshots_file_path_for(&self, project_id: &str) -> PathBuf {
        self.primary_dir()
            .join("ide_outbox")
            .join(format!("{}.snapshots.json", Self::sanitize_project_id(project_id)))
    }

    pub fn conflicts_file_path_for(&self, project_id: &str) -> PathBuf {
        self.primary_dir()
            .join("ide_outbox")
            .join(format!("{}.conflicts.json", Self::sanitize_project_id(project_id)))
    }

    fn read_snapshot_sidecars(&self, project_id: &str) -> HashMap<String, MutationSnapshotSidecar> {
        let path = self.snapshots_file_path_for(project_id);
        let Ok(raw) = fs::read_to_string(&path) else {
            return HashMap::new();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    fn write_snapshot_sidecars(
        &self,
        project_id: &str,
        map: &HashMap<String, MutationSnapshotSidecar>,
    ) {
        let path = self.snapshots_file_path_for(project_id);
        if map.is_empty() {
            let _ = fs::remove_file(&path);
            return;
        }
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(map) {
            let tmp = path.with_extension(format!("snapshots.tmp.{}", std::process::id()));
            if fs::write(&tmp, json).is_ok() {
                let _ = fs::rename(&tmp, &path);
            }
        }
    }

    fn save_snapshot_sidecar(
        &self,
        project_id: &str,
        mutation_id: &str,
        sidecar: MutationSnapshotSidecar,
    ) {
        let mut map = self.read_snapshot_sidecars(project_id);
        map.insert(mutation_id.to_string(), sidecar);
        self.write_snapshot_sidecars(project_id, &map);
    }

    fn remove_snapshot_sidecars(&self, project_id: &str, mutation_ids: &[String]) {
        if mutation_ids.is_empty() {
            return;
        }
        let mut map = self.read_snapshot_sidecars(project_id);
        let mut changed = false;
        for id in mutation_ids {
            if map.remove(id).is_some() {
                changed = true;
            }
        }
        if changed {
            self.write_snapshot_sidecars(project_id, &map);
        }
    }

    pub fn list_persisted_conflicts_impl(&self, project_id: &str) -> Vec<SyncConflictRecord> {
        let path = self.conflicts_file_path_for(project_id);
        let Ok(raw) = fs::read_to_string(&path) else {
            return Vec::new();
        };
        serde_json::from_str::<Vec<SyncConflictRecord>>(&raw).unwrap_or_default()
    }

    fn persist_conflict_record(&self, record: &SyncConflictRecord) -> Result<(), String> {
        let path = self.conflicts_file_path_for(&record.project_id);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Nie udało się utworzyć katalogu konfliktów: {e}"))?;
        }
        let mut existing = self.list_persisted_conflicts_impl(&record.project_id);
        existing.retain(|c| c.mutation_id != record.mutation_id && c.conflict_id != record.conflict_id);
        existing.push(record.clone());

        let json = serde_json::to_string_pretty(&existing)
            .map_err(|e| format!("Błąd serializacji konfliktu: {e}"))?;
        let tmp = path.with_extension(format!("conflicts.tmp.{}", std::process::id()));
        fs::write(&tmp, json).map_err(|e| format!("Błąd zapisu pliku konfliktów: {e}"))?;
        fs::rename(&tmp, &path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("Błąd aktualizacji pliku konfliktów: {e}")
        })?;
        Ok(())
    }

    pub fn resolve_persisted_conflict_impl(
        &self,
        project_id: &str,
        conflict_id: &str,
    ) -> Result<bool, String> {
        let path = self.conflicts_file_path_for(project_id);
        let mut existing = self.list_persisted_conflicts_impl(project_id);
        let before = existing.len();
        existing.retain(|c| c.conflict_id != conflict_id);
        if existing.len() == before {
            return Ok(false);
        }
        if existing.is_empty() {
            let _ = fs::remove_file(&path);
        } else {
            let json = serde_json::to_string_pretty(&existing)
                .map_err(|e| format!("Błąd serializacji konfliktów: {e}"))?;
            let tmp = path.with_extension(format!("conflicts.tmp.{}", std::process::id()));
            fs::write(&tmp, json).map_err(|e| format!("Błąd zapisu konfliktów: {e}"))?;
            fs::rename(&tmp, &path).map_err(|e| {
                let _ = fs::remove_file(&tmp);
                format!("Błąd zamiany pliku konfliktów: {e}")
            })?;
        }

        self.refresh_sync_counts(Some(project_id), None, None, None);
        Ok(true)
    }

    fn count_outbox_for(&self, project_id: &str) -> usize {
        let path = self.outbox_file_path_for(project_id);
        read_pending_mutations_from_path(&path)
            .map(|v| v.len())
            .unwrap_or(0)
    }

    fn refresh_sync_counts(
        &self,
        project_id: Option<&str>,
        status_override: Option<&str>,
        api_port: Option<Option<u16>>,
        last_error: Option<Option<String>>,
    ) -> SyncStatusState {
        let outbox_count = project_id.map(|p| self.count_outbox_for(p)).unwrap_or(0);
        let conflict_count = project_id
            .map(|p| self.list_persisted_conflicts_impl(p).len())
            .unwrap_or(0);

        let mut guard = self.sync_state.lock().unwrap_or_else(|e| e.into_inner());
        guard.outbox_count = outbox_count;
        guard.conflict_count = conflict_count;
        if let Some(st) = status_override {
            guard.status = st.to_string();
        }
        if let Some(port_opt) = api_port {
            guard.api_port = port_opt;
        }
        if let Some(err_opt) = last_error {
            guard.last_error = err_opt;
        }
        guard.clone()
    }

    fn build_request(
        &self,
        method: Method,
        url: &str,
        discovery: &ApiDiscovery,
        idempotency_key: Option<&str>,
    ) -> reqwest::RequestBuilder {
        let mut req = self
            .http
            .request(method, url)
            .header("X-Noven-Source", "noven_ide");
        if let Some(ref token) = discovery.token {
            req = req.bearer_auth(token);
        }
        if let Some(key) = idempotency_key {
            req = req.header("X-Idempotency-Key", key);
        }
        req
    }

    pub async fn list_projects_impl(&self) -> Result<Vec<Project>, String> {
        self.close_offline_db_handle();
        let discovery = self.discover_api();
        let url = format!("http://127.0.0.1:{}/api/projects", discovery.port);

        if let Ok(resp) = self
            .build_request(Method::GET, &url, &discovery, None)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(projects) = resp.json::<Vec<Project>>().await {
                    return Ok(projects);
                }
            }
        }

        match self.open_ro_db_and_read(|reader| {
            reader.list_projects().or_else(|err| {
                let msg = err.to_string().to_ascii_lowercase();
                if msg.contains("no such table") {
                    Ok(Vec::new())
                } else {
                    Err(err.to_string())
                }
            })
        }) {
            Ok(Some(list)) => Ok(list),
            Ok(None) => Ok(Vec::new()),
            Err(_) => Ok(Vec::new()),
        }
    }

    fn normalize_dir_for_match(raw: &str) -> String {
        let normalized = raw.trim().replace('\\', "/").trim_end_matches('/').to_string();
        if cfg!(windows) {
            normalized.to_ascii_lowercase()
        } else {
            normalized
        }
    }

    fn match_project_by_workspace<'a>(
        projects: &'a [Project],
        workspace_path: Option<&str>,
        fallback_slug: Option<&str>,
    ) -> Option<&'a Project> {
        if let Some(ws) = workspace_path.map(str::trim).filter(|s| !s.is_empty()) {
            let norm_ws = Self::normalize_dir_for_match(ws);
            if let Some(exact) = projects.iter().find(|p| {
                p.project_dir
                    .as_deref()
                    .map(Self::normalize_dir_for_match)
                    .is_some_and(|d| !d.is_empty() && d == norm_ws)
            }) {
                return Some(exact);
            }
            if let Some(nested) = projects.iter().find(|p| {
                p.project_dir
                    .as_deref()
                    .map(Self::normalize_dir_for_match)
                    .is_some_and(|d| {
                        !d.is_empty()
                            && (norm_ws.starts_with(&format!("{d}/"))
                                || d.starts_with(&format!("{norm_ws}/")))
                    })
            }) {
                return Some(nested);
            }
        }

        if let Some(slug) = fallback_slug.map(str::trim).filter(|s| !s.is_empty()) {
            let slug_lower = slug.to_ascii_lowercase();
            if let Some(by_id) = projects.iter().find(|p| p.id == slug) {
                return Some(by_id);
            }
            if let Some(by_name) = projects
                .iter()
                .find(|p| p.name.trim().to_ascii_lowercase() == slug_lower)
            {
                return Some(by_name);
            }
            if let Some(by_folder_name) = projects.iter().find(|p| {
                p.project_dir
                    .as_deref()
                    .and_then(|d| Path::new(d).file_name().and_then(|n| n.to_str()))
                    .is_some_and(|bn| bn.to_ascii_lowercase() == slug_lower)
            }) {
                return Some(by_folder_name);
            }
        }

        None
    }

    async fn try_fetch_context_online(
        &self,
        pid: &str,
        discovery: &ApiDiscovery,
    ) -> Result<ProjectContext, (Option<StatusCode>, String)> {
        let url = format!("http://127.0.0.1:{}/api/projects/{}/context", discovery.port, pid);
        let resp = self
            .build_request(Method::GET, &url, discovery, None)
            .send()
            .await
            .map_err(|e| (None, format!("Noven App niedostępny: {e}")))?;

        let status = resp.status();
        if status.is_success() {
            let ctx = resp
                .json::<ProjectContext>()
                .await
                .map_err(|e| (Some(status), format!("Nieprawidłowy JSON kontekstu: {e}")))?;
            Ok(ctx)
        } else {
            Err((Some(status), format!("HTTP {status}")))
        }
    }

    pub async fn fetch_project_context_impl(
        &self,
        project_id: Option<String>,
        workspace_path: Option<String>,
    ) -> Result<ProjectContextBridgeResult, String> {
        self.close_offline_db_handle();
        let discovery = self.discover_api();

        let raw_pid = project_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let raw_ws = workspace_path
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let mut resolved_pid = raw_pid.clone();
        let mut online_error: Option<String> = None;
        let mut server_reachable = false;

        if let Some(ref pid) = raw_pid {
            match self.try_fetch_context_online(pid, &discovery).await {
                Ok(ctx) => {
                    let effective_pid = ctx.project.id.clone();
                    {
                        let mut guard = self.cached_context.lock().unwrap_or_else(|e| e.into_inner());
                        *guard = Some(ctx.clone());
                    }
                    let conflicts = self.list_persisted_conflicts_impl(&effective_pid);
                    let sync = self.refresh_sync_counts(
                        Some(&effective_pid),
                        Some("online"),
                        Some(Some(discovery.port)),
                        Some(None),
                    );
                    return Ok(ProjectContextBridgeResult {
                        project_id: Some(effective_pid),
                        context: Some(ctx),
                        sync,
                        conflicts,
                    });
                }
                Err((status_opt, msg)) => {
                    if status_opt.is_some() {
                        server_reachable = true;
                    }
                    online_error = Some(msg);
                }
            }
        }

        // Resolve non-UUID project_id or workspace_path -> actual project UUID
        if resolved_pid.is_none() || server_reachable || raw_ws.is_some() {
            let projects = self.list_projects_impl().await.unwrap_or_default();
            if let Some(matched) =
                Self::match_project_by_workspace(&projects, raw_ws.as_deref(), raw_pid.as_deref())
            {
                let matched_id = matched.id.clone();
                if resolved_pid.as_deref() != Some(matched_id.as_str()) {
                    resolved_pid = Some(matched_id.clone());
                    if let Ok(ctx) = self.try_fetch_context_online(&matched_id, &discovery).await {
                        {
                            let mut guard =
                                self.cached_context.lock().unwrap_or_else(|e| e.into_inner());
                            *guard = Some(ctx.clone());
                        }
                        let conflicts = self.list_persisted_conflicts_impl(&matched_id);
                        let sync = self.refresh_sync_counts(
                            Some(&matched_id),
                            Some("online"),
                            Some(Some(discovery.port)),
                            Some(None),
                        );
                        return Ok(ProjectContextBridgeResult {
                            project_id: Some(matched_id),
                            context: Some(ctx),
                            sync,
                            conflicts,
                        });
                    }
                }
            }
        }

        // Offline RO-DB fallback (graceful if data.db / data.db.bak missing)
        if let Some(ref pid) = resolved_pid {
            let offline_ctx = self
                .open_ro_db_and_read(|reader| {
                    if let Some(ctx) = reader
                        .read_project_context(pid)
                        .map_err(|e| e.to_string())?
                    {
                        return Ok(Some(ctx));
                    }
                    if raw_ws.is_some() {
                        let projects = reader.list_projects().unwrap_or_default();
                        if let Some(matched) = Self::match_project_by_workspace(
                            &projects,
                            raw_ws.as_deref(),
                            Some(pid.as_str()),
                        ) {
                            return reader
                                .read_project_context(&matched.id)
                                .map_err(|e| e.to_string());
                        }
                    }
                    Ok(None)
                })
                .ok()
                .flatten()
                .flatten();

            if let Some(ctx) = offline_ctx {
                let effective_pid = ctx.project.id.clone();
                {
                    let mut guard = self.cached_context.lock().unwrap_or_else(|e| e.into_inner());
                    *guard = Some(ctx.clone());
                }
                let conflicts = self.list_persisted_conflicts_impl(&effective_pid);
                let sync = self.refresh_sync_counts(
                    Some(&effective_pid),
                    Some("offline"),
                    Some(None),
                    Some(online_error),
                );
                return Ok(ProjectContextBridgeResult {
                    project_id: Some(effective_pid),
                    context: Some(ctx),
                    sync,
                    conflicts,
                });
            }
        }

        {
            let mut guard = self.cached_context.lock().unwrap_or_else(|e| e.into_inner());
            *guard = None;
        }
        let conflicts = resolved_pid
            .as_deref()
            .map(|p| self.list_persisted_conflicts_impl(p))
            .unwrap_or_default();
        let sync = self.refresh_sync_counts(
            resolved_pid.as_deref(),
            Some("offline"),
            Some(None),
            Some(online_error),
        );

        Ok(ProjectContextBridgeResult {
            project_id: resolved_pid,
            context: None,
            sync,
            conflicts,
        })
    }

    pub async fn list_themes_impl(&self) -> Result<Vec<ThemeDescriptor>, String> {
        self.close_offline_db_handle();
        let discovery = self.discover_api();
        let url = format!("http://127.0.0.1:{}/api/themes", discovery.port);

        if let Ok(resp) = self
            .build_request(Method::GET, &url, &discovery, None)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(list) = resp.json::<Vec<ThemeDescriptor>>().await {
                    return Ok(list);
                }
            }
        }

        let mut seen = HashSet::new();
        let mut themes = Vec::new();
        for dir in self.noven_dirs() {
            let themes_dir = dir.join("themes");
            let Ok(entries) = fs::read_dir(&themes_dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()) != Some("nvtheme") {
                    continue;
                }
                let slug = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default()
                    .to_string();
                if slug.is_empty() || !seen.insert(slug.clone()) {
                    continue;
                }
                let Ok(raw) = fs::read_to_string(&path) else {
                    continue;
                };
                let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) else {
                    continue;
                };
                themes.push(ThemeDescriptor {
                    slug: slug.clone(),
                    path: path.to_string_lossy().to_string(),
                    id: parsed
                        .get("id")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&slug)
                        .to_string(),
                    name: parsed
                        .get("name")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&slug)
                        .to_string(),
                    author: parsed
                        .get("author")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string),
                    version: parsed
                        .get("version")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string),
                    variants: parsed
                        .get("variants")
                        .and_then(|v| v.as_object())
                        .map(|o| o.keys().cloned().collect())
                        .unwrap_or_default(),
                });
            }
        }

        Ok(themes)
    }

    fn sanitize_theme_slug(slug: &str) -> Result<String, String> {
        let trimmed = slug.trim().trim_end_matches(".nvtheme");
        if trimmed.is_empty()
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err("Nieprawidłowy identyfikator motywu .nvtheme".to_string());
        }
        Ok(trimmed.to_string())
    }

    pub async fn get_theme_impl(&self, slug: &str) -> Result<serde_json::Value, String> {
        self.close_offline_db_handle();
        let clean = Self::sanitize_theme_slug(slug)?;
        let discovery = self.discover_api();
        let url = format!("http://127.0.0.1:{}/api/themes/{}", discovery.port, clean);

        if let Ok(resp) = self
            .build_request(Method::GET, &url, &discovery, None)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    return Ok(val);
                }
            }
        }

        for dir in self.noven_dirs() {
            let path = dir.join("themes").join(format!("{clean}.nvtheme"));
            if path.exists() {
                let raw = fs::read_to_string(&path)
                    .map_err(|e| format!("Błąd odczytu motywu '{}': {e}", clean))?;
                let parsed: serde_json::Value = serde_json::from_str(&raw)
                    .map_err(|e| format!("Nieprawidłowy JSON motywu '{}': {e}", clean))?;
                return Ok(parsed);
            }
        }

        Err(format!("Nie znaleziono motywu .nvtheme: {clean}"))
    }

    pub async fn set_active_theme_impl(
        &self,
        theme: String,
        accent_color: Option<String>,
        custom_theme_path: Option<String>,
    ) -> Result<ActiveThemeResponse, String> {
        self.close_offline_db_handle();
        let discovery = self.discover_api();
        let url = format!("http://127.0.0.1:{}/api/themes/active", discovery.port);
        let body = serde_json::json!({
            "theme": theme,
            "accent_color": accent_color,
            "custom_theme_path": custom_theme_path,
            "source": "noven_ide",
        });

        if let Ok(resp) = self
            .build_request(Method::POST, &url, &discovery, None)
            .json(&body)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(active) = resp.json::<ActiveThemeResponse>().await {
                    return Ok(active);
                }
            }
        }

        // Offline / 404 / 501 fallback: persist directly via noven_core::settings
        let settings_path = self.primary_dir().join("settings.json");
        let mut settings = load_settings_from_path(&settings_path);
        settings.appearance.theme = body["theme"].as_str().unwrap_or("dark").to_string();
        if let Some(accent) = body["accent_color"].as_str() {
            settings.appearance.accent_color = accent.to_string();
        }
        if let Some(custom_path) = body["custom_theme_path"].as_str() {
            settings.appearance.custom_theme_path = Some(custom_path.to_string());
        }
        save_settings_to_path(&settings_path, &settings)
            .map_err(|e| format!("Błąd zapisu ustawień motywu offline: {e}"))?;

        Ok(ActiveThemeResponse {
            theme: settings.appearance.theme,
            accent_color: Some(settings.appearance.accent_color),
            custom_theme_path: settings.appearance.custom_theme_path,
        })
    }

    fn parse_method(method: &str) -> Result<Method, String> {
        Method::from_bytes(method.trim().to_ascii_uppercase().as_bytes())
            .map_err(|e| format!("Nieobsługiwana metoda HTTP '{}': {e}", method))
    }

    fn prepare_mutation_payload(
        payload: &serde_json::Value,
        base_updated_at: Option<&str>,
    ) -> serde_json::Value {
        let mut body = payload.clone();
        if let Some(obj) = body.as_object_mut() {
            obj.insert(
                "source".to_string(),
                serde_json::Value::String("noven_ide".to_string()),
            );
            if let Some(base_ts) = base_updated_at.map(str::trim).filter(|s| !s.is_empty()) {
                obj.insert(
                    "base_updated_at".to_string(),
                    serde_json::Value::String(base_ts.to_string()),
                );
            }
        }
        body
    }

    fn derive_entity_get_endpoint(endpoint: &str) -> String {
        let trimmed = endpoint.trim().split('?').next().unwrap_or(endpoint);
        for suffix in ["/move", "/schedule", "/complete", "/start", "/end"] {
            if let Some(stripped) = trimmed.strip_suffix(suffix) {
                return stripped.to_string();
            }
        }
        trimmed.to_string()
    }

    fn infer_entity_meta(
        endpoint: &str,
        explicit_type: Option<&str>,
        explicit_id: Option<&str>,
    ) -> (String, String) {
        let get_ep = Self::derive_entity_get_endpoint(endpoint);
        let segments: Vec<&str> = get_ep.split('/').filter(|s| !s.is_empty()).collect();
        let inferred_id = explicit_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| segments.last().copied().unwrap_or("unknown").to_string());

        let inferred_type = explicit_type
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(|| {
                if get_ep.contains("/notes/") {
                    "note".to_string()
                } else if get_ep.contains("/tasks/") {
                    "task".to_string()
                } else if get_ep.contains("/events/") {
                    "event".to_string()
                } else if get_ep.contains("/projects/") {
                    "project".to_string()
                } else {
                    "resource".to_string()
                }
            });

        (inferred_type, inferred_id)
    }

    async fn hydrate_conflict_record(
        &self,
        input: ConflictHydrationInput<'_>,
    ) -> SyncConflictRecord {
        let ConflictHydrationInput {
            discovery,
            project_id,
            mutation_id,
            method,
            endpoint,
            pending_payload,
            base_updated_at,
            sidecar,
        } = input;
        let get_endpoint = Self::derive_entity_get_endpoint(endpoint);
        let get_url = format!(
            "http://127.0.0.1:{}{}",
            discovery.port,
            if get_endpoint.starts_with('/') {
                get_endpoint.as_str()
            } else {
                ""
            }
        );

        let mut server_updated_at: Option<String> = None;
        let mut sqlite_truth = String::new();

        if let Ok(resp) = self
            .build_request(Method::GET, &get_url, discovery, None)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(val) = resp.json::<serde_json::Value>().await {
                    server_updated_at = val
                        .get("updated_at")
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string);
                    if endpoint.contains("/notes/") {
                        if let Some(content) = val.get("content").and_then(|v| v.as_str()) {
                            sqlite_truth = content.to_string();
                        }
                    }
                    if sqlite_truth.is_empty() {
                        sqlite_truth = serde_json::to_string_pretty(&val).unwrap_or_default();
                    }
                }
            }
        }

        let (entity_type, entity_id) = Self::infer_entity_meta(
            endpoint,
            sidecar.entity_type.as_deref(),
            sidecar.entity_id.as_deref(),
        );

        let disk_agent = sidecar.disk_snapshot.unwrap_or_else(|| {
            if entity_type == "note" {
                pending_payload
                    .get("content")
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string)
                    .unwrap_or_else(|| {
                        serde_json::to_string_pretty(pending_payload).unwrap_or_default()
                    })
            } else {
                serde_json::to_string_pretty(pending_payload).unwrap_or_default()
            }
        });

        let locked_by = sidecar.resource_path.as_deref().and_then(|rp| {
            locks::is_resource_locked(rp, Some("noven_ide"))
                .or_else(|| locks::get_lock(rp))
                .map(|l| l.locked_by)
        });

        SyncConflictRecord {
            conflict_id: Uuid::new_v4().to_string(),
            project_id: project_id.to_string(),
            mutation_id: mutation_id.to_string(),
            entity_type,
            entity_id,
            resource_path: sidecar.resource_path,
            endpoint: endpoint.to_string(),
            method: method.to_string(),
            base_updated_at,
            server_updated_at,
            base_snapshot: sidecar.base_snapshot.unwrap_or_default(),
            sqlite_truth,
            disk_agent,
            pending_payload: pending_payload.clone(),
            locked_by,
            created_at: Utc::now().to_rfc3339(),
        }
    }

    pub async fn queue_or_send_mutation_impl(
        &self,
        req: MutationRequest,
    ) -> Result<MutationBridgeResult, String> {
        self.close_offline_db_handle();
        let method = Self::parse_method(&req.method)?;
        let client_mutation_id = Uuid::new_v4().to_string();
        let body = Self::prepare_mutation_payload(&req.payload, req.base_updated_at.as_deref());
        let endpoint = if req.endpoint.starts_with('/') {
            req.endpoint.clone()
        } else {
            format!("/{}", req.endpoint)
        };

        let discovery = self.discover_api();
        let url = format!("http://127.0.0.1:{}{}", discovery.port, endpoint);

        let sidecar = MutationSnapshotSidecar {
            base_snapshot: req.base_snapshot.clone(),
            disk_snapshot: req.disk_snapshot.clone(),
            resource_path: req.resource_path.clone(),
            entity_type: req.entity_type.clone(),
            entity_id: req.entity_id.clone(),
        };

        match self
            .build_request(method.clone(), &url, &discovery, Some(&client_mutation_id))
            .json(&body)
            .send()
            .await
        {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    let replay = resp
                        .headers()
                        .get("x-idempotent-replay")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.eq_ignore_ascii_case("true"));
                    let parsed = resp.json::<serde_json::Value>().await.ok();
                    let sync = self.refresh_sync_counts(
                        Some(&req.project_id),
                        Some("online"),
                        Some(Some(discovery.port)),
                        Some(None),
                    );
                    return Ok(MutationBridgeResult {
                        status: "applied".to_string(),
                        replay,
                        response: parsed,
                        sync,
                        conflict: None,
                    });
                }

                if status == StatusCode::CONFLICT {
                    let conflict = self
                        .hydrate_conflict_record(ConflictHydrationInput {
                            discovery: &discovery,
                            project_id: &req.project_id,
                            mutation_id: &client_mutation_id,
                            method: method.as_str(),
                            endpoint: &endpoint,
                            pending_payload: &body,
                            base_updated_at: req.base_updated_at.clone(),
                            sidecar,
                        })
                        .await;
                    self.persist_conflict_record(&conflict)?;
                    let sync = self.refresh_sync_counts(
                        Some(&req.project_id),
                        Some("online"),
                        Some(Some(discovery.port)),
                        Some(Some("Wykryto konflikt wersji (409 Conflict)".to_string())),
                    );
                    return Ok(MutationBridgeResult {
                        status: "conflict".to_string(),
                        replay: false,
                        response: None,
                        sync,
                        conflict: Some(conflict),
                    });
                }

                if status.is_server_error() {
                    return self
                        .enqueue_offline_mutation(
                            &req.project_id,
                            client_mutation_id,
                            req.base_updated_at,
                            req.op,
                            endpoint,
                            method.as_str().to_string(),
                            body,
                            sidecar,
                            format!("Serwer zwrócił błąd {status}; zapisano w outbox"),
                        );
                }

                let err_body = resp.text().await.unwrap_or_default();
                Err(format!("Błąd żądania ({status}): {err_body}"))
            }
            Err(err) => self.enqueue_offline_mutation(
                &req.project_id,
                client_mutation_id,
                req.base_updated_at,
                req.op,
                endpoint,
                method.as_str().to_string(),
                body,
                sidecar,
                format!("Tryb offline ({err})"),
            ),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn enqueue_offline_mutation(
        &self,
        project_id: &str,
        client_mutation_id: String,
        base_updated_at: Option<String>,
        op: String,
        endpoint: String,
        method: String,
        payload: serde_json::Value,
        sidecar: MutationSnapshotSidecar,
        reason: String,
    ) -> Result<MutationBridgeResult, String> {
        let mutation = OutboxMutation {
            client_mutation_id: client_mutation_id.clone(),
            base_updated_at,
            op,
            endpoint,
            method,
            payload,
            created_at: Utc::now().to_rfc3339(),
        };
        let outbox_path = self.outbox_file_path_for(project_id);
        append_mutation_to_path(&outbox_path, &mutation)
            .map_err(|e| format!("Błąd zapisu mutacji do outbox: {e}"))?;

        if sidecar.base_snapshot.is_some()
            || sidecar.disk_snapshot.is_some()
            || sidecar.resource_path.is_some()
            || sidecar.entity_type.is_some()
            || sidecar.entity_id.is_some()
        {
            self.save_snapshot_sidecar(project_id, &client_mutation_id, sidecar);
        }

        let sync = self.refresh_sync_counts(
            Some(project_id),
            Some("offline"),
            Some(None),
            Some(Some(reason)),
        );

        Ok(MutationBridgeResult {
            status: "queued".to_string(),
            replay: false,
            response: None,
            sync,
            conflict: None,
        })
    }

    pub async fn flush_outbox_impl(
        &self,
        project_id: &str,
        app_handle: Option<&AppHandle>,
    ) -> Result<FlushOutboxResult, String> {
        self.close_offline_db_handle();
        let outbox_path = self.outbox_file_path_for(project_id);
        let pending = read_pending_mutations_from_path(&outbox_path)
            .map_err(|e| format!("Błąd odczytu kolejki outbox: {e}"))?;

        if pending.is_empty() {
            let sync = self.refresh_sync_counts(Some(project_id), None, None, None);
            if let Some(app) = app_handle {
                let _ = app.emit("ide:sync-state", &sync);
            }
            return Ok(FlushOutboxResult {
                applied_count: 0,
                conflict_count: 0,
                remaining_count: 0,
                conflicts: Vec::new(),
                sync,
            });
        }

        let discovery = self.discover_api();
        let mut sidecars = self.read_snapshot_sidecars(project_id);
        let mut done_ids: Vec<String> = Vec::new();
        let mut new_conflicts: Vec<SyncConflictRecord> = Vec::new();
        let mut applied_count = 0usize;
        let mut replay_error: Option<String> = None;
        let mut server_online = false;

        for mutation in &pending {
            let method = match Self::parse_method(&mutation.method) {
                Ok(m) => m,
                Err(e) => {
                    replay_error = Some(e);
                    break;
                }
            };
            let endpoint = if mutation.endpoint.starts_with('/') {
                mutation.endpoint.clone()
            } else {
                format!("/{}", mutation.endpoint)
            };
            let url = format!("http://127.0.0.1:{}{}", discovery.port, endpoint);
            let body = Self::prepare_mutation_payload(
                &mutation.payload,
                mutation.base_updated_at.as_deref(),
            );

            match self
                .build_request(
                    method.clone(),
                    &url,
                    &discovery,
                    Some(&mutation.client_mutation_id),
                )
                .json(&body)
                .send()
                .await
            {
                Ok(resp) => {
                    let status = resp.status();
                    if status.is_success() {
                        server_online = true;
                        applied_count += 1;
                        done_ids.push(mutation.client_mutation_id.clone());
                    } else if status == StatusCode::CONFLICT {
                        server_online = true;
                        let sidecar = sidecars
                            .remove(&mutation.client_mutation_id)
                            .unwrap_or_default();
                        let conflict = self
                            .hydrate_conflict_record(ConflictHydrationInput {
                                discovery: &discovery,
                                project_id,
                                mutation_id: &mutation.client_mutation_id,
                                method: method.as_str(),
                                endpoint: &endpoint,
                                pending_payload: &body,
                                base_updated_at: mutation.base_updated_at.clone(),
                                sidecar,
                            })
                            .await;
                        self.persist_conflict_record(&conflict)?;
                        done_ids.push(mutation.client_mutation_id.clone());
                        if let Some(app) = app_handle {
                            let _ = app.emit("ide:sync-conflict", &conflict);
                        }
                        new_conflicts.push(conflict);
                    } else if status.is_server_error() {
                        replay_error = Some(format!("Serwer zwrócił {status} podczas replay outbox"));
                        break;
                    } else {
                        server_online = true;
                        let txt = resp.text().await.unwrap_or_default();
                        replay_error = Some(format!("Błąd replay ({status}): {txt}"));
                        break;
                    }
                }
                Err(err) => {
                    replay_error = Some(format!("Brak połączenia z Noven App: {err}"));
                    break;
                }
            }
        }

        if !done_ids.is_empty() {
            remove_committed_mutations_from_path(&outbox_path, &done_ids)
                .map_err(|e| format!("Błąd czyszczenia outbox po replay: {e}"))?;
            self.remove_snapshot_sidecars(project_id, &done_ids);
        }

        let remaining_count = self.count_outbox_for(project_id);
        let status_str = if server_online {
            Some("online")
        } else if replay_error.is_some() {
            Some("offline")
        } else {
            None
        };
        let port_opt = if server_online {
            Some(Some(discovery.port))
        } else {
            Some(None)
        };
        let sync = self.refresh_sync_counts(
            Some(project_id),
            status_str,
            port_opt,
            Some(replay_error),
        );

        if let Some(app) = app_handle {
            let _ = app.emit("ide:sync-state", &sync);
        }

        Ok(FlushOutboxResult {
            applied_count,
            conflict_count: new_conflicts.len(),
            remaining_count,
            conflicts: new_conflicts,
            sync,
        })
    }

    pub(crate) fn noven_app_exe_names() -> &'static [&'static str] {
        if cfg!(windows) {
            &["Noven.exe", "noven-app.exe", "app.exe"]
        } else {
            &["noven", "noven-app", "app"]
        }
    }

    /// Builds ordered candidate executable paths for locating Noven App.
    ///
    /// Priority order:
    /// 1. `NOVEN_APP_BIN` environment override
    /// 2. Sibling executable in the same directory as `current_exe`
    /// 3. Monorepo `target/release` and `target/debug` relative to `current_exe` / workspace
    /// 4. Standard install paths (`%LOCALAPPDATA%\Programs\Noven\...`, `<ProgramFiles>\Noven\...`)
    /// 5. Unix standard install paths on non-Windows (`/Applications/...`, `/usr/local/bin`, `/usr/bin`)
    pub(crate) fn resolve_noven_app_binary_candidates(
        env_override: Option<&str>,
        current_exe: Option<&Path>,
        local_app_data: Option<&str>,
        program_files: Option<&str>,
    ) -> Vec<PathBuf> {
        let exe_names = Self::noven_app_exe_names();
        let mut candidates: Vec<PathBuf> = Vec::new();
        let mut seen: HashSet<PathBuf> = HashSet::new();

        let mut push_unique = |path: PathBuf| {
            if seen.insert(path.clone()) {
                candidates.push(path);
            }
        };

        // 1. NOVEN_APP_BIN override
        if let Some(raw) = env_override.map(str::trim).filter(|s| !s.is_empty()) {
            push_unique(PathBuf::from(raw));
        }

        // 2. Sibling binary in same directory as current_exe
        if let Some(exe) = current_exe {
            if let Some(parent) = exe.parent() {
                for name in exe_names {
                    push_unique(parent.join(name));
                }
            }

            // 3. Monorepo target/release & target/debug relative to current_exe / workspace
            let mut target_dirs: Vec<PathBuf> = Vec::new();
            for ancestor in exe.ancestors().skip(1).take(7) {
                if ancestor
                    .file_name()
                    .is_some_and(|n| n.eq_ignore_ascii_case("target"))
                {
                    target_dirs.push(ancestor.to_path_buf());
                } else {
                    let nested_target = ancestor.join("target");
                    if nested_target.is_dir() {
                        target_dirs.push(nested_target);
                    }
                }
            }
            for target_dir in target_dirs {
                for profile in ["release", "debug"] {
                    for name in exe_names {
                        push_unique(target_dir.join(profile).join(name));
                    }
                }
            }
        }

        // 4. Standard install paths
        if let Some(local_dir) = local_app_data.map(str::trim).filter(|s| !s.is_empty()) {
            let base = PathBuf::from(local_dir).join("Programs").join("Noven");
            for name in exe_names {
                push_unique(base.join(name));
            }
        }

        let effective_program_files = program_files
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or(if cfg!(windows) {
                Some(r"C:\Program Files")
            } else {
                None
            });
        if let Some(pf_dir) = effective_program_files {
            let base = PathBuf::from(pf_dir).join("Noven");
            for name in exe_names {
                push_unique(base.join(name));
            }
        }

        // 5. Unix standard install locations
        #[cfg(not(windows))]
        {
            let unix_bases = [
                Path::new("/Applications/Noven.app/Contents/MacOS"),
                Path::new("/usr/local/bin"),
                Path::new("/usr/bin"),
            ];
            for base in unix_bases {
                for name in exe_names {
                    push_unique(base.join(name));
                }
            }
        }

        candidates
    }

    fn current_noven_app_binary_candidates() -> Vec<PathBuf> {
        let env_override = std::env::var("NOVEN_APP_BIN").ok();
        let current_exe = std::env::current_exe().ok();
        let local_app_data = std::env::var("LOCALAPPDATA").ok();
        let program_files = std::env::var("ProgramFiles")
            .ok()
            .or_else(|| std::env::var("PROGRAMFILES").ok());

        Self::resolve_noven_app_binary_candidates(
            env_override.as_deref(),
            current_exe.as_deref(),
            local_app_data.as_deref(),
            program_files.as_deref(),
        )
    }

    fn find_noven_app_binary_with_candidates() -> Result<PathBuf, Vec<PathBuf>> {
        let candidates = Self::current_noven_app_binary_candidates();
        if let Some(found) = candidates.iter().find(|p| p.is_file()) {
            return Ok(found.clone());
        }

        if let Ok(path_var) = std::env::var("PATH") {
            let exe_names = Self::noven_app_exe_names();
            for dir in std::env::split_paths(&path_var) {
                for name in exe_names {
                    let candidate = dir.join(name);
                    if candidate.is_file() {
                        return Ok(candidate);
                    }
                }
            }
        }

        Err(candidates)
    }

    fn format_missing_binary_error(candidates: &[PathBuf], action_hint: &str) -> String {
        let exe_label = if cfg!(windows) {
            "Noven.exe"
        } else {
            "noven"
        };
        if candidates.is_empty() {
            return format!(
                "Nie znaleziono pliku wykonywalnego Noven App ({exe_label}). Ustaw NOVEN_APP_BIN lub {action_hint}."
            );
        }
        let searched = candidates
            .iter()
            .map(|p| format!("  - {}", p.display()))
            .collect::<Vec<_>>()
            .join("\n");
        format!(
            "Nie znaleziono pliku wykonywalnego Noven App ({exe_label}). Ustaw NOVEN_APP_BIN lub {action_hint}.\nSprawdzone lokalizacje:\n{searched}"
        )
    }

    pub fn find_noven_app_binary() -> Option<PathBuf> {
        Self::find_noven_app_binary_with_candidates().ok()
    }

    async fn check_health(&self, port: u16) -> bool {
        let url = format!("http://127.0.0.1:{port}/api/health");
        match self.http.get(&url).send().await {
            Ok(resp) => resp.status().is_success(),
            Err(_) => false,
        }
    }

    pub async fn start_noven_app_background_impl(
        &self,
        project_id: Option<String>,
        app_handle: Option<&AppHandle>,
    ) -> Result<SyncStatusState, String> {
        self.close_offline_db_handle();

        let initial_discovery = self.discover_api();
        if !self.check_health(initial_discovery.port).await {
            let bin_path = match Self::find_noven_app_binary_with_candidates() {
                Ok(path) => path,
                Err(candidates) => {
                    let msg = Self::format_missing_binary_error(
                        &candidates,
                        "uruchom Noven App ręcznie",
                    );
                    let sync = self.refresh_sync_counts(
                        project_id.as_deref(),
                        Some("offline"),
                        Some(None),
                        Some(Some(msg.clone())),
                    );
                    if let Some(app) = app_handle {
                        let _ = app.emit("ide:sync-state", &sync);
                    }
                    return Err(msg);
                }
            };

            Command::new(&bin_path)
                .arg("--minimized")
                .spawn()
                .map_err(|e| format!("Nie udało się uruchomić Noven App w tle: {e}"))?;

            let deadline = tokio::time::Instant::now() + Duration::from_secs(8);
            let mut healthy = false;
            while tokio::time::Instant::now() < deadline {
                self.close_offline_db_handle();
                let d = self.discover_api();
                if self.check_health(d.port).await {
                    healthy = true;
                    break;
                }
                tokio::time::sleep(Duration::from_millis(150)).await;
            }

            if !healthy {
                let msg = "Noven App uruchomiony w tle, ale API nie odpowiedziało w ciągu 8s."
                    .to_string();
                let sync = self.refresh_sync_counts(
                    project_id.as_deref(),
                    Some("offline"),
                    Some(None),
                    Some(Some(msg.clone())),
                );
                if let Some(app) = app_handle {
                    let _ = app.emit("ide:sync-state", &sync);
                }
                return Err(msg);
            }
        }

        let discovery = self.discover_api();
        let mut sync = self.refresh_sync_counts(
            project_id.as_deref(),
            Some("online"),
            Some(Some(discovery.port)),
            Some(None),
        );

        if let Some(ref pid) = project_id {
            if let Ok(flush_res) = self.flush_outbox_impl(pid, app_handle).await {
                sync = flush_res.sync;
            }
        } else if let Some(app) = app_handle {
            let _ = app.emit("ide:sync-state", &sync);
        }

        Ok(sync)
    }

    pub async fn open_in_noven_app_impl(
        &self,
        project_id: Option<String>,
        note_id: Option<String>,
    ) -> Result<(), String> {
        self.close_offline_db_handle();

        let bin_path = Self::find_noven_app_binary_with_candidates()
            .map_err(|candidates| {
                Self::format_missing_binary_error(&candidates, "otwórz Noven App ręcznie")
            })?;

        let mut args: Vec<String> = Vec::new();
        if let Some(pid) = project_id.filter(|s| !s.trim().is_empty()) {
            args.push("--project".to_string());
            args.push(pid);
        }
        if let Some(nid) = note_id.filter(|s| !s.trim().is_empty()) {
            args.push("--note".to_string());
            args.push(nid);
        }

        Command::new(&bin_path)
            .args(&args)
            .spawn()
            .map_err(|e| format!("Nie udało się otworzyć Noven App: {e}"))?;

        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum WsEventAction {
    ThemeChanged(serde_json::Value),
    DomainEvent(serde_json::Value),
    Ignore,
}

/// Classifies an incoming WebSocket JSON frame from Noven App into the IDE Tauri event action.
/// Suppresses self-originated `theme.changed` echoes (`source == "noven_ide"`), `pong`,
/// and `connection.established` control messages.
pub(crate) fn classify_ws_event(raw_text: &str) -> WsEventAction {
    let Ok(ev) = serde_json::from_str::<serde_json::Value>(raw_text) else {
        return WsEventAction::Ignore;
    };
    let ev_type = ev
        .get("type")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let source = ev
        .get("source")
        .and_then(|v| v.as_str())
        .unwrap_or_default();

    if ev_type == "theme.changed" {
        if source == "noven_ide" {
            return WsEventAction::Ignore;
        }
        let mut payload = ev
            .get("payload")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({}));
        if let Some(obj) = payload.as_object_mut() {
            obj.insert(
                "source".to_string(),
                serde_json::Value::String(source.to_string()),
            );
        }
        return WsEventAction::ThemeChanged(payload);
    }

    if ev_type != "pong" && ev_type != "connection.established" && !ev_type.is_empty() {
        return WsEventAction::DomainEvent(ev);
    }

    WsEventAction::Ignore
}

pub fn start_ws_listener(app_handle: AppHandle, state: Arc<IdeBridgeState>) {
    {
        let mut running = state.ws_running.lock().unwrap_or_else(|e| e.into_inner());
        if *running {
            return;
        }
        *running = true;
    }

    tauri::async_runtime::spawn(async move {
        let mut backoff_secs = 2u64;

        loop {
            state.close_offline_db_handle();
            let discovery = state.discover_api();
            let token_q = discovery.token.clone().unwrap_or_default();
            let ws_url = format!(
                "ws://127.0.0.1:{}/ws?token={}",
                discovery.port, token_q
            );

            match connect_async(ws_url).await {
                Ok((mut ws_stream, _resp)) => {
                    backoff_secs = 2;
                    let active_pid = {
                        let ctx_guard = state
                            .cached_context
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        ctx_guard.as_ref().map(|c| c.project.id.clone())
                    };
                    let sync = state.refresh_sync_counts(
                        active_pid.as_deref(),
                        Some("online"),
                        Some(Some(discovery.port)),
                        Some(None),
                    );
                    let _ = app_handle.emit(
                        "ide:connection-changed",
                        serde_json::json!({
                            "connected": true,
                            "status": "online",
                            "api_port": discovery.port,
                            "error": serde_json::Value::Null,
                        }),
                    );
                    let _ = app_handle.emit("ide:sync-state", &sync);

                    while let Some(msg_res) = ws_stream.next().await {
                        match msg_res {
                            Ok(WsMessage::Text(txt)) => match classify_ws_event(&txt) {
                                WsEventAction::ThemeChanged(payload) => {
                                    let _ = app_handle.emit("ide:theme-changed", &payload);
                                }
                                WsEventAction::DomainEvent(ev) => {
                                    let _ = app_handle.emit("ide:domain-event", &ev);
                                }
                                WsEventAction::Ignore => {}
                            },
                            Ok(WsMessage::Close(_)) | Err(_) => break,
                            Ok(_) => {}
                        }
                    }

                    let active_pid = {
                        let ctx_guard = state
                            .cached_context
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        ctx_guard.as_ref().map(|c| c.project.id.clone())
                    };
                    let sync = state.refresh_sync_counts(
                        active_pid.as_deref(),
                        Some("reconnecting"),
                        Some(None),
                        Some(Some("Rozłączono WebSocket z Noven App".to_string())),
                    );
                    let _ = app_handle.emit(
                        "ide:connection-changed",
                        serde_json::json!({
                            "connected": false,
                            "status": "reconnecting",
                            "api_port": serde_json::Value::Null,
                            "error": "Rozłączono WebSocket z Noven App",
                        }),
                    );
                    let _ = app_handle.emit("ide:sync-state", &sync);
                }
                Err(err) => {
                    let active_pid = {
                        let ctx_guard = state
                            .cached_context
                            .lock()
                            .unwrap_or_else(|e| e.into_inner());
                        ctx_guard.as_ref().map(|c| c.project.id.clone())
                    };
                    let err_msg = format!("Brak połączenia WS: {err}");
                    let sync = state.refresh_sync_counts(
                        active_pid.as_deref(),
                        Some("offline"),
                        Some(None),
                        Some(Some(err_msg.clone())),
                    );
                    let _ = app_handle.emit(
                        "ide:connection-changed",
                        serde_json::json!({
                            "connected": false,
                            "status": "offline",
                            "api_port": serde_json::Value::Null,
                            "error": err_msg,
                        }),
                    );
                    let _ = app_handle.emit("ide:sync-state", &sync);
                }
            }

            tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
            backoff_secs = (backoff_secs * 2).min(10);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    type SeenHeadersList = Arc<Mutex<Vec<(String, Option<String>, Option<String>)>>>;

    #[derive(Clone)]
    struct MockServerState {
        token: String,
        seen_headers: SeenHeadersList,
        force_conflict: Arc<Mutex<bool>>,
        return_not_found_on_themes: bool,
        server_note_content: Arc<Mutex<String>>,
        server_updated_at: Arc<Mutex<String>>,
        projects_json: Arc<Mutex<serde_json::Value>>,
        context_by_pid: Arc<Mutex<HashMap<String, serde_json::Value>>>,
    }

    impl MockServerState {
        fn new(token: &str) -> Self {
            Self {
                token: token.to_string(),
                seen_headers: Arc::new(Mutex::new(Vec::new())),
                force_conflict: Arc::new(Mutex::new(false)),
                return_not_found_on_themes: false,
                server_note_content: Arc::new(Mutex::new(String::new())),
                server_updated_at: Arc::new(Mutex::new(String::new())),
                projects_json: Arc::new(Mutex::new(serde_json::json!([]))),
                context_by_pid: Arc::new(Mutex::new(HashMap::new())),
            }
        }
    }

    fn temp_noven_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "noven_ide_bridge_{label}_{}_{}",
            std::process::id(),
            Uuid::new_v4().simple()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn read_http_request(
        stream: &mut tokio::net::TcpStream,
    ) -> Option<(String, String, HashMap<String, String>, String)> {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 4096];
        let header_end = loop {
            let n = stream.read(&mut tmp).await.ok()?;
            if n == 0 {
                return None;
            }
            buf.extend_from_slice(&tmp[..n]);
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos;
            }
        };

        let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
        let mut lines = header_str.lines();
        let req_line = lines.next()?.trim().to_string();
        let mut parts = req_line.split_whitespace();
        let method = parts.next()?.to_string();
        let path = parts.next()?.to_string();

        let mut headers = HashMap::new();
        let mut content_len = 0usize;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                let kl = k.trim().to_ascii_lowercase();
                let vv = v.trim().to_string();
                if kl == "content-length" {
                    content_len = vv.parse::<usize>().unwrap_or(0);
                }
                headers.insert(kl, vv);
            }
        }

        let body_start = header_end + 4;
        while buf.len() < body_start + content_len {
            let n = stream.read(&mut tmp).await.ok()?;
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
        }
        let body = String::from_utf8_lossy(
            &buf[body_start..(body_start + content_len).min(buf.len())],
        )
        .to_string();

        Some((method, path, headers, body))
    }

    async fn write_http_response(
        stream: &mut tokio::net::TcpStream,
        status: u16,
        reason: &str,
        body: &serde_json::Value,
    ) {
        let json_bytes = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
        let head = format!(
            "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            json_bytes.len()
        );
        let _ = stream.write_all(head.as_bytes()).await;
        let _ = stream.write_all(&json_bytes).await;
        let _ = stream.flush().await;
    }

    async fn spawn_mock_server(mock_state: MockServerState) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut stream, _addr)) = listener.accept().await {
                let st = mock_state.clone();
                tokio::spawn(async move {
                    let Some((method, path, headers, body)) = read_http_request(&mut stream).await
                    else {
                        return;
                    };

                    if path == "/api/health" && method == "GET" {
                        write_http_response(
                            &mut stream,
                            200,
                            "OK",
                            &serde_json::json!({ "status": "ok" }),
                        )
                        .await;
                        return;
                    }

                    let auth = headers.get("authorization").cloned();
                    if auth.as_deref() != Some(format!("Bearer {}", st.token).as_str()) {
                        write_http_response(
                            &mut stream,
                            401,
                            "Unauthorized",
                            &serde_json::json!({ "error": "unauthorized" }),
                        )
                        .await;
                        return;
                    }

                    if path == "/api/projects" && method == "GET" {
                        let projs = st.projects_json.lock().unwrap().clone();
                        write_http_response(&mut stream, 200, "OK", &projs).await;
                        return;
                    }

                    if let Some(rest) = path.strip_prefix("/api/projects/") {
                        if let Some(pid) = rest.strip_suffix("/context") {
                            if method == "GET" {
                                let ctx_opt = st.context_by_pid.lock().unwrap().get(pid).cloned();
                                match ctx_opt {
                                    Some(ctx) => {
                                        write_http_response(&mut stream, 200, "OK", &ctx).await;
                                    }
                                    None => {
                                        write_http_response(
                                            &mut stream,
                                            501,
                                            "Not Implemented",
                                            &serde_json::json!({ "error": "not implemented" }),
                                        )
                                        .await;
                                    }
                                }
                                return;
                            }
                        }

                        let segs: Vec<&str> = rest.split('/').collect();
                        if segs.len() == 3 && segs[1] == "notes" {
                            let pid = segs[0];
                            let nid = segs[2];
                            if method == "PUT" {
                                let idem = headers.get("x-idempotency-key").cloned();
                                let src = headers.get("x-noven-source").cloned();
                                st.seen_headers.lock().unwrap().push((
                                    nid.to_string(),
                                    idem,
                                    src,
                                ));

                                if *st.force_conflict.lock().unwrap() {
                                    write_http_response(
                                        &mut stream,
                                        409,
                                        "Conflict",
                                        &serde_json::json!({ "error": "Konflikt wersji notatki" }),
                                    )
                                    .await;
                                    return;
                                }

                                let parsed_body: serde_json::Value =
                                    serde_json::from_str(&body).unwrap_or_default();
                                if let Some(content) =
                                    parsed_body.get("content").and_then(|v| v.as_str())
                                {
                                    *st.server_note_content.lock().unwrap() = content.to_string();
                                }
                                let updated_at = st.server_updated_at.lock().unwrap().clone();
                                let cur_content = st.server_note_content.lock().unwrap().clone();
                                write_http_response(
                                    &mut stream,
                                    200,
                                    "OK",
                                    &serde_json::json!({
                                        "id": nid,
                                        "content": cur_content,
                                        "updated_at": updated_at,
                                    }),
                                )
                                .await;
                                return;
                            } else if method == "GET" {
                                let updated_at = st.server_updated_at.lock().unwrap().clone();
                                let cur_content = st.server_note_content.lock().unwrap().clone();
                                write_http_response(
                                    &mut stream,
                                    200,
                                    "OK",
                                    &serde_json::json!({
                                        "id": nid,
                                        "project_id": pid,
                                        "title": "Architektura",
                                        "content": cur_content,
                                        "updated_at": updated_at,
                                    }),
                                )
                                .await;
                                return;
                            }
                        }
                    }

                    if path == "/api/themes" || path == "/api/themes/active" {
                        if st.return_not_found_on_themes {
                            write_http_response(
                                &mut stream,
                                404,
                                "Not Found",
                                &serde_json::json!({ "error": "not implemented" }),
                            )
                            .await;
                        } else {
                            write_http_response(
                                &mut stream,
                                200,
                                "OK",
                                &serde_json::json!([]),
                            )
                            .await;
                        }
                        return;
                    }

                    write_http_response(
                        &mut stream,
                        404,
                        "Not Found",
                        &serde_json::json!({ "error": "unknown route" }),
                    )
                    .await;
                });
            }
        });
        port
    }

    #[tokio::test]
    async fn test_offline_queue_and_sequential_replay_headers() {
        let noven_dir = temp_noven_dir("replay");
        let unused_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dead_port = unused_listener.local_addr().unwrap().port();
        drop(unused_listener);

        fs::write(noven_dir.join(".api_port"), dead_port.to_string()).unwrap();
        fs::write(noven_dir.join(".api_token"), "tok_test_replay").unwrap();

        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());

        let res1 = state
            .queue_or_send_mutation_impl(MutationRequest {
                project_id: "proj-1".to_string(),
                op: "update_note".to_string(),
                method: "PUT".to_string(),
                endpoint: "/api/projects/proj-1/notes/note-1".to_string(),
                payload: serde_json::json!({ "content": "v1" }),
                base_updated_at: Some("2026-12-14T00:00:00Z".to_string()),
                base_snapshot: Some("v0".to_string()),
                disk_snapshot: Some("v1".to_string()),
                resource_path: Some("docs/arch.nvt".to_string()),
                entity_type: Some("note".to_string()),
                entity_id: Some("note-1".to_string()),
            })
            .await
            .unwrap();

        assert_eq!(res1.status, "queued");
        assert_eq!(res1.sync.status, "offline");
        assert_eq!(res1.sync.outbox_count, 1);

        let res2 = state
            .queue_or_send_mutation_impl(MutationRequest {
                project_id: "proj-1".to_string(),
                op: "update_note".to_string(),
                method: "PUT".to_string(),
                endpoint: "/api/projects/proj-1/notes/note-2".to_string(),
                payload: serde_json::json!({ "content": "v2" }),
                base_updated_at: Some("2026-12-14T00:05:00Z".to_string()),
                base_snapshot: None,
                disk_snapshot: None,
                resource_path: None,
                entity_type: None,
                entity_id: None,
            })
            .await
            .unwrap();
        assert_eq!(res2.status, "queued");
        assert_eq!(res2.sync.outbox_count, 2);

        let pending =
            read_pending_mutations_from_path(&state.outbox_file_path_for("proj-1")).unwrap();
        assert_eq!(pending.len(), 2);
        assert_eq!(
            pending[0].base_updated_at.as_deref(),
            Some("2026-12-14T00:00:00Z")
        );
        assert_ne!(pending[0].client_mutation_id, pending[1].client_mutation_id);

        let mut mock_state = MockServerState::new("tok_test_replay");
        mock_state.server_note_content = Arc::new(Mutex::new("v0".to_string()));
        mock_state.server_updated_at =
            Arc::new(Mutex::new("2026-12-14T01:00:00Z".to_string()));
        let seen = Arc::clone(&mock_state.seen_headers);
        let live_port = spawn_mock_server(mock_state).await;
        fs::write(noven_dir.join(".api_port"), live_port.to_string()).unwrap();

        let flush = state.flush_outbox_impl("proj-1", None).await.unwrap();
        assert_eq!(flush.applied_count, 2);
        assert_eq!(flush.conflict_count, 0);
        assert_eq!(flush.remaining_count, 0);
        assert_eq!(flush.sync.status, "online");
        assert_eq!(flush.sync.outbox_count, 0);

        let recorded = seen.lock().unwrap();
        assert_eq!(recorded.len(), 2);
        assert_eq!(recorded[0].0, "note-1");
        assert_eq!(
            recorded[0].1.as_deref(),
            Some(pending[0].client_mutation_id.as_str())
        );
        assert_eq!(recorded[0].2.as_deref(), Some("noven_ide"));
        assert_eq!(recorded[1].0, "note-2");
        assert_eq!(
            recorded[1].1.as_deref(),
            Some(pending[1].client_mutation_id.as_str())
        );
        assert_eq!(recorded[1].2.as_deref(), Some("noven_ide"));

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[tokio::test]
    async fn test_409_conflict_hydrates_sqlite_truth_and_persists() {
        let noven_dir = temp_noven_dir("conflict409");
        let mut mock_state = MockServerState::new("tok_conflict");
        mock_state.force_conflict = Arc::new(Mutex::new(true));
        mock_state.server_note_content =
            Arc::new(Mutex::new("SQLite server truth content".to_string()));
        mock_state.server_updated_at =
            Arc::new(Mutex::new("2026-12-14T02:00:00Z".to_string()));
        let port = spawn_mock_server(mock_state).await;
        fs::write(noven_dir.join(".api_port"), port.to_string()).unwrap();
        fs::write(noven_dir.join(".api_token"), "tok_conflict").unwrap();

        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());
        let res = state
            .queue_or_send_mutation_impl(MutationRequest {
                project_id: "proj-c".to_string(),
                op: "update_note".to_string(),
                method: "PUT".to_string(),
                endpoint: "/api/projects/proj-c/notes/note-9".to_string(),
                payload: serde_json::json!({ "content": "Agent disk content" }),
                base_updated_at: Some("2026-12-14T01:00:00Z".to_string()),
                base_snapshot: Some("Original base content".to_string()),
                disk_snapshot: Some("Agent disk content".to_string()),
                resource_path: Some("docs/conflict.nvt".to_string()),
                entity_type: Some("note".to_string()),
                entity_id: Some("note-9".to_string()),
            })
            .await
            .unwrap();

        assert_eq!(res.status, "conflict");
        let conflict = res.conflict.expect("Conflict record should be present");
        assert_eq!(conflict.entity_type, "note");
        assert_eq!(conflict.entity_id, "note-9");
        assert_eq!(conflict.base_snapshot, "Original base content");
        assert_eq!(conflict.sqlite_truth, "SQLite server truth content");
        assert_eq!(conflict.disk_agent, "Agent disk content");
        assert_eq!(
            conflict.server_updated_at.as_deref(),
            Some("2026-12-14T02:00:00Z")
        );
        assert_eq!(res.sync.conflict_count, 1);

        let persisted = state.list_persisted_conflicts_impl("proj-c");
        assert_eq!(persisted.len(), 1);
        assert_eq!(persisted[0].conflict_id, conflict.conflict_id);

        let removed = state
            .resolve_persisted_conflict_impl("proj-c", &conflict.conflict_id)
            .unwrap();
        assert!(removed);
        assert!(state.list_persisted_conflicts_impl("proj-c").is_empty());

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[tokio::test]
    async fn test_graceful_fallback_on_404_501_and_workspace_resolution() {
        let noven_dir = temp_noven_dir("fallback");
        let themes_dir = noven_dir.join("themes");
        fs::create_dir_all(&themes_dir).unwrap();
        fs::write(
            themes_dir.join("nord.nvtheme"),
            serde_json::json!({
                "schema_version": 1,
                "id": "nord",
                "name": "Nord Ice",
                "author": "Noven",
                "version": "1.0.0",
                "variants": { "dark": {} }
            })
            .to_string(),
        )
        .unwrap();

        let mut mock_state = MockServerState::new("tok_fb");
        mock_state.return_not_found_on_themes = true;
        mock_state.projects_json = Arc::new(Mutex::new(serde_json::json!([
            {
                "id": "uuid-real-42",
                "name": "Noven Repo",
                "short_desc": "",
                "color": "#6366f1",
                "has_sprints": false,
                "created_at": "2026-12-01",
                "updated_at": "2026-12-14",
                "sort_order": 0,
                "is_archived": false,
                "project_dir": "C:/Projects/Noven"
            }
        ])));
        mock_state.context_by_pid.lock().unwrap().insert(
            "uuid-real-42".to_string(),
            serde_json::json!({
                "project": {
                    "id": "uuid-real-42",
                    "name": "Noven Repo",
                    "short_desc": "",
                    "color": "#6366f1",
                    "has_sprints": false,
                    "created_at": "2026-12-01",
                    "updated_at": "2026-12-14",
                    "sort_order": 0,
                    "is_archived": false,
                    "project_dir": "C:/Projects/Noven"
                },
                "columns": [],
                "active_sprint": null,
                "tasks_summary": { "total": 0, "open": 0, "done": 0, "overdue": 0, "by_id": {} },
                "notes_index": [],
                "active_locks": []
            }),
        );

        let port = spawn_mock_server(mock_state).await;
        fs::write(noven_dir.join(".api_port"), port.to_string()).unwrap();
        fs::write(noven_dir.join(".api_token"), "tok_fb").unwrap();

        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());

        // Non-UUID slug + workspace_path resolves to uuid-real-42 via normalized project_dir!
        let resolved_res = state
            .fetch_project_context_impl(
                Some("local-slug".to_string()),
                Some("C:\\Projects\\Noven\\".to_string()),
            )
            .await
            .unwrap();
        assert_eq!(resolved_res.project_id.as_deref(), Some("uuid-real-42"));
        assert!(resolved_res.context.is_some());
        assert_eq!(resolved_res.sync.status, "online");

        // 501 on unknown /context + no data.db -> returns Ok with context: None, sync.status: "offline"
        let ctx_res = state
            .fetch_project_context_impl(Some("non-uuid-slug".to_string()), None)
            .await
            .unwrap();
        assert!(ctx_res.context.is_none());
        assert_eq!(ctx_res.sync.status, "offline");

        // 404 on /api/themes -> falls back to <noven_dir>/themes/*.nvtheme
        let themes = state.list_themes_impl().await.unwrap();
        assert_eq!(themes.len(), 1);
        assert_eq!(themes[0].slug, "nord");
        assert_eq!(themes[0].name, "Nord Ice");

        // 404 on /api/themes/active -> falls back to settings.json
        let active = state
            .set_active_theme_impl("midnight".to_string(), Some("#38bdf8".to_string()), None)
            .await
            .unwrap();
        assert_eq!(active.theme, "midnight");
        assert_eq!(active.accent_color.as_deref(), Some("#38bdf8"));

        // start_noven_app_background when server absent & binary missing -> graceful Err (no panic)
        let unused_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dead_port = unused_listener.local_addr().unwrap().port();
        drop(unused_listener);
        fs::write(noven_dir.join(".api_port"), dead_port.to_string()).unwrap();

        let prev_bin = std::env::var_os("NOVEN_APP_BIN");
        std::env::set_var("NOVEN_APP_BIN", noven_dir.join("missing_noven_app.exe"));
        if IdeBridgeState::find_noven_app_binary().is_none() {
            let launch_res = state
                .start_noven_app_background_impl(Some("proj-1".to_string()), None)
                .await;
            assert!(launch_res.is_err());
        }
        if let Some(prev) = prev_bin {
            std::env::set_var("NOVEN_APP_BIN", prev);
        } else {
            std::env::remove_var("NOVEN_APP_BIN");
        }

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[tokio::test]
    async fn test_ro_db_handle_release_allows_file_rotation_and_supports_bak_fallback() {
        let noven_dir = temp_noven_dir("rodb_release");
        let db_path = noven_dir.join("data.db");
        let bak_path = noven_dir.join("data.db.bak");

        fs::write(&bak_path, b"placeholder").unwrap();
        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());
        assert_eq!(state.find_db_path(), Some(db_path));

        let ctx_res = state
            .fetch_project_context_impl(Some("p-missing".to_string()), None)
            .await
            .unwrap();
        assert!(ctx_res.context.is_none());
        assert!(state.ro_db.lock().unwrap().is_none());

        fs::rename(&bak_path, noven_dir.join("data.db.rotated")).unwrap();
        assert!(!bak_path.exists());

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[test]
    fn test_classify_ws_event_theme_echo_and_domain_routing() {
        // Self-originated theme.changed from noven_ide must be ignored to avoid echo loops
        let echo = serde_json::json!({
            "type": "theme.changed",
            "source": "noven_ide",
            "payload": { "theme": "obsidian-indigo", "accent_color": "#6366f1" }
        })
        .to_string();
        assert_eq!(classify_ws_event(&echo), WsEventAction::Ignore);

        // External theme.changed from Noven App UI forwards payload with injected source
        let external = serde_json::json!({
            "type": "theme.changed",
            "source": "ui",
            "payload": { "theme": "nord", "accent_color": "#38bdf8" }
        })
        .to_string();
        match classify_ws_event(&external) {
            WsEventAction::ThemeChanged(payload) => {
                assert_eq!(payload["theme"], "nord");
                assert_eq!(payload["accent_color"], "#38bdf8");
                assert_eq!(payload["source"], "ui");
            }
            other => panic!("Expected ThemeChanged, got {other:?}"),
        }

        // Missing payload object still emits an object with source injected
        let minimal = serde_json::json!({ "type": "theme.changed", "source": "api" }).to_string();
        match classify_ws_event(&minimal) {
            WsEventAction::ThemeChanged(payload) => {
                assert_eq!(payload["source"], "api");
            }
            other => panic!("Expected ThemeChanged, got {other:?}"),
        }

        // Control and malformed frames are ignored
        assert_eq!(
            classify_ws_event(r#"{"type":"pong","source":"app"}"#),
            WsEventAction::Ignore
        );
        assert_eq!(
            classify_ws_event(r#"{"type":"connection.established","source":"app"}"#),
            WsEventAction::Ignore
        );
        assert_eq!(classify_ws_event("not-json"), WsEventAction::Ignore);

        // Domain events are forwarded intact
        let domain = serde_json::json!({
            "type": "task.moved",
            "source": "ui",
            "payload": { "task_id": "t-1", "column_id": "c-done" }
        })
        .to_string();
        match classify_ws_event(&domain) {
            WsEventAction::DomainEvent(ev) => {
                assert_eq!(ev["type"], "task.moved");
                assert_eq!(ev["payload"]["task_id"], "t-1");
            }
            other => panic!("Expected DomainEvent, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn test_flush_outbox_mixed_apply_409_conflict_and_500_retry_retention() {
        let noven_dir = temp_noven_dir("mixed_flush");
        let token = "tok_mixed";
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen_idem = Arc::new(Mutex::new(Vec::<(String, Option<String>)>::new()));
        let seen_clone = Arc::clone(&seen_idem);

        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let seen_inner = Arc::clone(&seen_clone);
                tokio::spawn(async move {
                    let Some((method, path, headers, _body)) = read_http_request(&mut stream).await
                    else {
                        return;
                    };
                    if path.ends_with("/note-ok") && method == "PUT" {
                        seen_inner
                            .lock()
                            .unwrap()
                            .push((path.clone(), headers.get("x-idempotency-key").cloned()));
                        let json = serde_json::json!({ "id": "note-ok", "updated_at": "2026-12-20T10:00:00Z" });
                        let bytes = serde_json::to_vec(&json).unwrap();
                        let head = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nX-Idempotent-Replay: true\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            bytes.len()
                        );
                        let _ = stream.write_all(head.as_bytes()).await;
                        let _ = stream.write_all(&bytes).await;
                    } else if path.ends_with("/note-conflict") && method == "PUT" {
                        seen_inner
                            .lock()
                            .unwrap()
                            .push((path.clone(), headers.get("x-idempotency-key").cloned()));
                        write_http_response(
                            &mut stream,
                            409,
                            "Conflict",
                            &serde_json::json!({ "error": "stale base_updated_at" }),
                        )
                        .await;
                    } else if path.ends_with("/note-conflict") && method == "GET" {
                        write_http_response(
                            &mut stream,
                            200,
                            "OK",
                            &serde_json::json!({
                                "id": "note-conflict",
                                "content": "Server version during flush",
                                "updated_at": "2026-12-20T11:00:00Z"
                            }),
                        )
                        .await;
                    } else if path.ends_with("/note-500") && method == "PUT" {
                        seen_inner
                            .lock()
                            .unwrap()
                            .push((path.clone(), headers.get("x-idempotency-key").cloned()));
                        write_http_response(
                            &mut stream,
                            500,
                            "Internal Server Error",
                            &serde_json::json!({ "error": "db busy" }),
                        )
                        .await;
                    }
                });
            }
        });

        fs::write(noven_dir.join(".api_port"), port.to_string()).unwrap();
        fs::write(noven_dir.join(".api_token"), token).unwrap();

        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());
        let outbox_path = state.outbox_file_path_for("proj-mix");

        let mut_ok = OutboxMutation {
            client_mutation_id: "idem-ok-1".to_string(),
            base_updated_at: Some("2026-12-20T09:00:00Z".to_string()),
            op: "update_note".to_string(),
            endpoint: "/api/projects/proj-mix/notes/note-ok".to_string(),
            method: "PUT".to_string(),
            payload: serde_json::json!({ "content": "ok content" }),
            created_at: "2026-12-20T09:01:00Z".to_string(),
        };
        let mut_conflict = OutboxMutation {
            client_mutation_id: "idem-conf-2".to_string(),
            base_updated_at: Some("2026-12-20T08:00:00Z".to_string()),
            op: "update_note".to_string(),
            endpoint: "/api/projects/proj-mix/notes/note-conflict".to_string(),
            method: "PUT".to_string(),
            payload: serde_json::json!({ "content": "offline agent content" }),
            created_at: "2026-12-20T09:02:00Z".to_string(),
        };
        let mut_500 = OutboxMutation {
            client_mutation_id: "idem-500-3".to_string(),
            base_updated_at: None,
            op: "update_note".to_string(),
            endpoint: "/api/projects/proj-mix/notes/note-500".to_string(),
            method: "PUT".to_string(),
            payload: serde_json::json!({ "content": "retry me later" }),
            created_at: "2026-12-20T09:03:00Z".to_string(),
        };

        append_mutation_to_path(&outbox_path, &mut_ok).unwrap();
        append_mutation_to_path(&outbox_path, &mut_conflict).unwrap();
        append_mutation_to_path(&outbox_path, &mut_500).unwrap();
        state.save_snapshot_sidecar(
            "proj-mix",
            "idem-conf-2",
            MutationSnapshotSidecar {
                base_snapshot: Some("base v0".to_string()),
                disk_snapshot: Some("offline agent content".to_string()),
                resource_path: Some("docs/mix.nvt".to_string()),
                entity_type: Some("note".to_string()),
                entity_id: Some("note-conflict".to_string()),
            },
        );

        let flush = state.flush_outbox_impl("proj-mix", None).await.unwrap();
        assert_eq!(flush.applied_count, 1);
        assert_eq!(flush.conflict_count, 1);
        assert_eq!(flush.remaining_count, 1);
        assert_eq!(flush.conflicts.len(), 1);
        assert_eq!(flush.conflicts[0].base_snapshot, "base v0");
        assert_eq!(flush.conflicts[0].sqlite_truth, "Server version during flush");
        assert_eq!(
            flush.conflicts[0].server_updated_at.as_deref(),
            Some("2026-12-20T11:00:00Z")
        );
        assert_eq!(flush.sync.outbox_count, 1);
        assert_eq!(flush.sync.conflict_count, 1);
        assert!(flush.sync.last_error.as_deref().unwrap_or("").contains("500"));

        // Verify only the 500 mutation remains queued with its original idempotency key
        let remaining = read_pending_mutations_from_path(&outbox_path).unwrap();
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].client_mutation_id, "idem-500-3");

        // Verify exact idempotency keys were forwarded in order
        let keys = seen_idem.lock().unwrap();
        assert_eq!(keys.len(), 3);
        assert_eq!(keys[0].1.as_deref(), Some("idem-ok-1"));
        assert_eq!(keys[1].1.as_deref(), Some("idem-conf-2"));
        assert_eq!(keys[2].1.as_deref(), Some("idem-500-3"));

        // Snapshot sidecar for committed conflict mutation must have been cleaned up
        assert!(state.read_snapshot_sidecars("proj-mix").is_empty());

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[tokio::test]
    async fn test_idempotent_replay_flag_and_500_enqueues_offline() {
        let noven_dir = temp_noven_dir("idem_500");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                tokio::spawn(async move {
                    let Some((_method, path, _headers, _body)) = read_http_request(&mut stream).await
                    else {
                        return;
                    };
                    if path.contains("replay-note") {
                        let json = serde_json::json!({ "id": "replay-note", "ok": true });
                        let bytes = serde_json::to_vec(&json).unwrap();
                        let head = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nX-Idempotent-Replay: true\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            bytes.len()
                        );
                        let _ = stream.write_all(head.as_bytes()).await;
                        let _ = stream.write_all(&bytes).await;
                    } else {
                        write_http_response(
                            &mut stream,
                            503,
                            "Service Unavailable",
                            &serde_json::json!({ "error": "shutting down" }),
                        )
                        .await;
                    }
                });
            }
        });

        fs::write(noven_dir.join(".api_port"), port.to_string()).unwrap();
        fs::write(noven_dir.join(".api_token"), "tok_idem").unwrap();
        let state = IdeBridgeState::with_test_noven_dir(LaunchContext::default(), noven_dir.clone());

        let replay_res = state
            .queue_or_send_mutation_impl(MutationRequest {
                project_id: "p1".to_string(),
                op: "update_note".to_string(),
                method: "PUT".to_string(),
                endpoint: "/api/projects/p1/notes/replay-note".to_string(),
                payload: serde_json::json!({ "content": "same" }),
                base_updated_at: None,
                base_snapshot: None,
                disk_snapshot: None,
                resource_path: None,
                entity_type: None,
                entity_id: None,
            })
            .await
            .unwrap();
        assert_eq!(replay_res.status, "applied");
        assert!(replay_res.replay);

        let queued_res = state
            .queue_or_send_mutation_impl(MutationRequest {
                project_id: "p1".to_string(),
                op: "update_note".to_string(),
                method: "PUT".to_string(),
                endpoint: "/api/projects/p1/notes/failing-note".to_string(),
                payload: serde_json::json!({ "content": "save offline" }),
                base_updated_at: None,
                base_snapshot: None,
                disk_snapshot: None,
                resource_path: None,
                entity_type: None,
                entity_id: None,
            })
            .await
            .unwrap();
        assert_eq!(queued_res.status, "queued");
        assert_eq!(queued_res.sync.outbox_count, 1);

        let _ = fs::remove_dir_all(&noven_dir);
    }

    #[test]
    fn test_resolve_noven_app_binary_candidates_priority_order() {
        let exe_names = IdeBridgeState::noven_app_exe_names();
        let primary_exe = exe_names[0];
        let env_bin = if cfg!(windows) {
            r"C:\custom\MyNoven.exe"
        } else {
            "/custom/my-noven"
        };
        let current_exe = if cfg!(windows) {
            Path::new(r"C:\repo\target\debug\noven-ide.exe")
        } else {
            Path::new("/repo/target/debug/noven-ide")
        };
        let local_app_data = if cfg!(windows) {
            r"C:\Users\dev\AppData\Local"
        } else {
            "/home/dev/.local/share"
        };
        let program_files = if cfg!(windows) {
            r"C:\Program Files"
        } else {
            "/opt"
        };

        let candidates = IdeBridgeState::resolve_noven_app_binary_candidates(
            Some(env_bin),
            Some(current_exe),
            Some(local_app_data),
            Some(program_files),
        );

        let expected_env = PathBuf::from(env_bin);
        let expected_sibling = current_exe.parent().unwrap().join(primary_exe);
        let target_root = current_exe.parent().unwrap().parent().unwrap();
        let expected_release = target_root.join("release").join(primary_exe);
        let expected_debug = target_root.join("debug").join(primary_exe);
        let expected_local = PathBuf::from(local_app_data)
            .join("Programs")
            .join("Noven")
            .join(primary_exe);
        let expected_pf = PathBuf::from(program_files)
            .join("Noven")
            .join(primary_exe);

        let pos = |p: &PathBuf| {
            candidates
                .iter()
                .position(|c| c == p)
                .unwrap_or_else(|| panic!("Missing candidate: {}", p.display()))
        };

        let i_env = pos(&expected_env);
        let i_sib = pos(&expected_sibling);
        let i_rel = pos(&expected_release);
        let i_dbg = pos(&expected_debug);
        let i_loc = pos(&expected_local);
        let i_pf = pos(&expected_pf);

        assert_eq!(i_env, 0);
        assert!(i_env < i_sib, "NOVEN_APP_BIN must precede sibling");
        assert!(i_sib < i_rel, "sibling must precede target/release");
        assert!(i_rel < i_loc, "target/release must precede LOCALAPPDATA");
        assert!(i_loc < i_pf, "LOCALAPPDATA must precede Program Files");
        // target/debug matches the sibling path here and must be deduplicated
        assert_eq!(i_dbg, i_sib);

        let unique: HashSet<_> = candidates.iter().collect();
        assert_eq!(unique.len(), candidates.len(), "candidates must be deduplicated");
    }

    #[test]
    fn test_resolve_noven_app_binary_candidates_env_override_and_sibling_discovery() {
        let root = temp_noven_dir("bin_candidates");
        let exe_names = IdeBridgeState::noven_app_exe_names();
        let primary_exe = exe_names[0];

        let override_bin = root.join("override_bin").join(primary_exe);
        let ide_dir = root.join("target").join("debug");
        let ide_exe = ide_dir.join("noven-ide.exe");
        let sibling_bin = ide_dir.join(primary_exe);
        let release_bin = root.join("target").join("release").join(primary_exe);

        fs::create_dir_all(override_bin.parent().unwrap()).unwrap();
        fs::create_dir_all(&ide_dir).unwrap();
        fs::create_dir_all(release_bin.parent().unwrap()).unwrap();
        fs::write(&override_bin, b"").unwrap();
        fs::write(&sibling_bin, b"").unwrap();
        fs::write(&release_bin, b"").unwrap();

        // 1. Existing NOVEN_APP_BIN wins over sibling and target/release
        let with_override = IdeBridgeState::resolve_noven_app_binary_candidates(
            Some(override_bin.to_str().unwrap()),
            Some(&ide_exe),
            None,
            None,
        );
        assert_eq!(
            with_override.into_iter().find(|p| p.is_file()),
            Some(override_bin.clone())
        );

        // 2. Whitespace / missing NOVEN_APP_BIN falls through to sibling
        let missing_override = root.join("does_not_exist.exe");
        let with_missing_override = IdeBridgeState::resolve_noven_app_binary_candidates(
            Some(missing_override.to_str().unwrap()),
            Some(&ide_exe),
            None,
            None,
        );
        assert_eq!(with_missing_override[0], missing_override);
        assert_eq!(
            with_missing_override.iter().find(|p| p.is_file()).cloned(),
            Some(sibling_bin.clone())
        );

        // 3. Removing sibling falls through to monorepo target/release
        fs::remove_file(&sibling_bin).unwrap();
        let release_fallback = IdeBridgeState::resolve_noven_app_binary_candidates(
            Some("   "),
            Some(&ide_exe),
            None,
            None,
        );
        assert_eq!(
            release_fallback.into_iter().find(|p| p.is_file()),
            Some(release_bin.clone())
        );

        // 4. Error formatting lists searched locations clearly
        let err = IdeBridgeState::format_missing_binary_error(
            &[missing_override.clone(), sibling_bin.clone()],
            "uruchom Noven App ręcznie",
        );
        assert!(err.contains("Sprawdzone lokalizacje:"));
        assert!(err.contains(&missing_override.display().to_string()));
        assert!(err.contains(&sibling_bin.display().to_string()));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn test_resolve_noven_app_binary_candidates_monorepo_ancestor_and_empty_inputs() {
        let root = temp_noven_dir("bin_monorepo");
        let exe_names = IdeBridgeState::noven_app_exe_names();
        let primary_exe = exe_names[0];

        let nested_exe = root
            .join("apps")
            .join("noven-ide")
            .join("bin")
            .join("noven-ide.exe");
        let target_release = root.join("target").join("release");
        let target_debug = root.join("target").join("debug");
        fs::create_dir_all(&target_release).unwrap();
        fs::create_dir_all(&target_debug).unwrap();

        let candidates = IdeBridgeState::resolve_noven_app_binary_candidates(
            None,
            Some(&nested_exe),
            None,
            None,
        );
        let rel_pos = candidates
            .iter()
            .position(|p| *p == target_release.join(primary_exe))
            .expect("monorepo target/release candidate should be discovered");
        let dbg_pos = candidates
            .iter()
            .position(|p| *p == target_debug.join(primary_exe))
            .expect("monorepo target/debug candidate should be discovered");
        assert!(rel_pos < dbg_pos, "target/release must precede target/debug");

        // All-None inputs still yield platform default install candidates
        let defaults =
            IdeBridgeState::resolve_noven_app_binary_candidates(None, None, None, None);
        assert!(!defaults.is_empty());

        let _ = fs::remove_dir_all(&root);
    }
}
