use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::watch;
use uuid::Uuid;

pub const DEFAULT_GODOT_LSP_HOST: &str = "127.0.0.1";
pub const DEFAULT_GODOT_LSP_PORT: u16 = 6005;
const MAX_LSP_FRAME_BYTES: usize = 16 * 1024 * 1024; // 16 MiB safety cap

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LspTransport {
    Stdio {
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        cwd: Option<String>,
    },
    Tcp {
        #[serde(default = "default_tcp_host")]
        host: String,
        #[serde(default = "default_tcp_port")]
        port: u16,
    },
}

fn default_tcp_host() -> String {
    DEFAULT_GODOT_LSP_HOST.to_string()
}

fn default_tcp_port() -> u16 {
    DEFAULT_GODOT_LSP_PORT
}

impl LspTransport {
    pub fn kind_label(&self) -> &'static str {
        match self {
            LspTransport::Stdio { .. } => "stdio",
            LspTransport::Tcp { .. } => "tcp",
        }
    }

    pub fn endpoint_label(&self) -> String {
        match self {
            LspTransport::Stdio { command, args, .. } => {
                if args.is_empty() {
                    command.clone()
                } else {
                    format!("{command} {}", args.join(" "))
                }
            }
            LspTransport::Tcp { host, port } => format!("{host}:{port}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspSessionConfig {
    #[serde(default)]
    pub session_id: Option<String>,
    pub language: String,
    #[serde(default)]
    pub root_uri: Option<String>,
    pub transport: LspTransport,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LspSessionStatus {
    Starting,
    Connected,
    Reconnecting,
    Stopped,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LspSessionInfo {
    pub session_id: String,
    pub language: String,
    pub transport_kind: String,
    pub endpoint: String,
    pub status: LspSessionStatus,
    pub retry_attempt: u32,
    #[serde(default)]
    pub last_error: Option<String>,
    pub diagnostics_count: usize,
    pub started_at: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum LspDiagnosticSeverity {
    Error,
    Warning,
    Info,
    Hint,
}

impl LspDiagnosticSeverity {
    pub fn from_lsp_number(value: u64) -> Self {
        match value {
            1 => LspDiagnosticSeverity::Error,
            2 => LspDiagnosticSeverity::Warning,
            3 => LspDiagnosticSeverity::Info,
            _ => LspDiagnosticSeverity::Hint,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LspDiagnostic {
    pub uri: String,
    pub file_path: String,
    pub severity: LspDiagnosticSeverity,
    /// 1-based line number for editor/UI navigation.
    pub line: u32,
    /// 1-based column number for editor/UI navigation.
    pub col: u32,
    /// 1-based end line number.
    pub end_line: u32,
    /// 1-based end column number.
    pub end_col: u32,
    pub message: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub code: Option<String>,
    #[serde(default)]
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LspDiagnosticsEvent {
    pub session_id: String,
    pub uri: String,
    pub file_path: String,
    pub diagnostics: Vec<LspDiagnostic>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReconnectBackoff {
    base_ms: u64,
    max_ms: u64,
    attempt: u32,
    max_attempts: Option<u32>,
}

impl ReconnectBackoff {
    pub fn new(base_ms: u64, max_ms: u64, max_attempts: Option<u32>) -> Self {
        let safe_base = base_ms.max(1);
        let safe_max = max_ms.max(safe_base);
        Self {
            base_ms: safe_base,
            max_ms: safe_max,
            attempt: 0,
            max_attempts,
        }
    }

    pub fn godot_default() -> Self {
        Self::new(1_000, 30_000, None)
    }

    pub fn attempt(&self) -> u32 {
        self.attempt
    }

    pub fn is_exhausted(&self) -> bool {
        self.max_attempts.is_some_and(|max| self.attempt >= max)
    }

    pub fn next_delay(&mut self) -> Option<Duration> {
        if self.is_exhausted() {
            return None;
        }
        let exp = self.attempt.min(16);
        let scaled = self.base_ms.saturating_mul(1u64 << exp);
        let delay_ms = scaled.min(self.max_ms);
        self.attempt = self.attempt.saturating_add(1);
        Some(Duration::from_millis(delay_ms))
    }

    pub fn reset(&mut self) {
        self.attempt = 0;
    }
}

/// Encodes a JSON-RPC message with the standard LSP `Content-Length` header.
pub fn encode_lsp_message(payload: &serde_json::Value) -> Result<Vec<u8>, String> {
    let body = serde_json::to_vec(payload)
        .map_err(|e| format!("Failed to serialize LSP JSON-RPC payload: {e}"))?;
    let header = format!("Content-Length: {}\r\n\r\n", body.len());
    let mut frame = Vec::with_capacity(header.len() + body.len());
    frame.extend_from_slice(header.as_bytes());
    frame.extend_from_slice(&body);
    Ok(frame)
}

/// Extracts `Content-Length` from an LSP header block.
pub fn parse_lsp_content_length(header_block: &str) -> Result<usize, String> {
    for line in header_block.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some((key, val)) = trimmed.split_once(':') {
            if key.trim().eq_ignore_ascii_case("content-length") {
                let len = val
                    .trim()
                    .parse::<usize>()
                    .map_err(|e| format!("Invalid LSP Content-Length header: {e}"))?;
                if len > MAX_LSP_FRAME_BYTES {
                    return Err(format!(
                        "LSP frame exceeds maximum size ({len} > {MAX_LSP_FRAME_BYTES})"
                    ));
                }
                return Ok(len);
            }
        }
    }
    Err("Missing Content-Length header in LSP frame".to_string())
}

/// Attempts to decode a single LSP JSON-RPC frame from an incremental byte buffer.
/// Returns `Ok(None)` when more bytes are needed, draining only complete decoded frames.
pub fn try_decode_lsp_frame(buffer: &mut Vec<u8>) -> Result<Option<serde_json::Value>, String> {
    let header_end_info = buffer
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|pos| (pos, 4usize))
        .or_else(|| {
            buffer
                .windows(2)
                .position(|w| w == b"\n\n")
                .map(|pos| (pos, 2usize))
        });

    let Some((header_end, sep_len)) = header_end_info else {
        return Ok(None);
    };

    let header_str = std::str::from_utf8(&buffer[..header_end])
        .map_err(|e| format!("Invalid UTF-8 in LSP headers: {e}"))?;
    let content_len = parse_lsp_content_length(header_str)?;
    let body_start = header_end + sep_len;
    let frame_end = body_start
        .checked_add(content_len)
        .ok_or_else(|| "LSP Content-Length overflow".to_string())?;

    if buffer.len() < frame_end {
        return Ok(None);
    }

    let body_bytes = buffer[body_start..frame_end].to_vec();
    buffer.drain(..frame_end);

    let value: serde_json::Value = serde_json::from_slice(&body_bytes)
        .map_err(|e| format!("Invalid JSON in LSP message body: {e}"))?;
    Ok(Some(value))
}

async fn read_lsp_message<R: AsyncBufRead + Unpin>(
    reader: &mut R,
) -> Result<Option<serde_json::Value>, String> {
    let mut header_block = String::new();
    let mut line = String::new();

    loop {
        line.clear();
        let bytes = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("LSP read header error: {e}"))?;
        if bytes == 0 {
            return Ok(None);
        }
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if trimmed.is_empty() {
            if header_block.is_empty() {
                continue;
            }
            break;
        }
        header_block.push_str(&line);
    }

    let content_len = parse_lsp_content_length(&header_block)?;
    let mut body = vec![0u8; content_len];
    reader
        .read_exact(&mut body)
        .await
        .map_err(|e| format!("LSP read body error: {e}"))?;

    let msg: serde_json::Value = serde_json::from_slice(&body)
        .map_err(|e| format!("LSP invalid JSON payload: {e}"))?;
    Ok(Some(msg))
}

async fn write_lsp_message<W: AsyncWrite + Unpin>(
    writer: &mut W,
    payload: &serde_json::Value,
) -> Result<(), String> {
    let frame = encode_lsp_message(payload)?;
    writer
        .write_all(&frame)
        .await
        .map_err(|e| format!("LSP write error: {e}"))?;
    writer
        .flush()
        .await
        .map_err(|e| format!("LSP flush error: {e}"))?;
    Ok(())
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(decoded) = u8::from_str_radix(hex, 16) {
                out.push(decoded);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Converts a `file://` URI into a normalized display/lookup file path.
pub fn uri_to_file_path(uri: &str) -> String {
    let trimmed = uri.trim();
    if let Some(rest) = trimmed.strip_prefix("file:///") {
        let decoded = percent_decode(rest);
        let bytes = decoded.as_bytes();
        // Windows drive letter path: file:///C:/path -> C:/path
        if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return decoded;
        }
        return format!("/{decoded}");
    }
    if let Some(rest) = trimmed.strip_prefix("file://") {
        return percent_decode(rest);
    }
    trimmed.to_string()
}

fn normalize_file_key(path: &str) -> String {
    let norm = path.trim().replace('\\', "/");
    if cfg!(windows) {
        norm.to_ascii_lowercase()
    } else {
        norm
    }
}

/// Parses an LSP `textDocument/publishDiagnostics` notification into `(uri, file_path, diagnostics)`.
/// Returns `None` for any other JSON-RPC message.
pub fn parse_publish_diagnostics(
    msg: &serde_json::Value,
    session_id: &str,
) -> Option<(String, String, Vec<LspDiagnostic>)> {
    if msg.get("method").and_then(|v| v.as_str()) != Some("textDocument/publishDiagnostics") {
        return None;
    }
    let params = msg.get("params")?;
    let uri = params.get("uri")?.as_str()?.to_string();
    let file_path = uri_to_file_path(&uri);
    let raw_diags = params.get("diagnostics")?.as_array()?;

    let mut out = Vec::with_capacity(raw_diags.len());
    for item in raw_diags {
        let Some(message) = item.get("message").and_then(|v| v.as_str()) else {
            continue;
        };
        let range = item.get("range");
        let start = range.and_then(|r| r.get("start"));
        let end = range.and_then(|r| r.get("end"));

        let line = start
            .and_then(|s| s.get("line"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
            .saturating_add(1) as u32;
        let col = start
            .and_then(|s| s.get("character"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0)
            .saturating_add(1) as u32;
        let end_line = end
            .and_then(|e| e.get("line"))
            .and_then(|v| v.as_u64())
            .map(|n| n.saturating_add(1) as u32)
            .unwrap_or(line);
        let end_col = end
            .and_then(|e| e.get("character"))
            .and_then(|v| v.as_u64())
            .map(|n| n.saturating_add(1) as u32)
            .unwrap_or(col);

        let severity_num = item.get("severity").and_then(|v| v.as_u64()).unwrap_or(1);
        let severity = LspDiagnosticSeverity::from_lsp_number(severity_num);
        let source = item
            .get("source")
            .and_then(|v| v.as_str())
            .map(ToString::to_string);
        let code = item.get("code").and_then(|v| {
            if let Some(s) = v.as_str() {
                Some(s.to_string())
            } else {
                v.as_i64().map(|n| n.to_string())
            }
        });

        out.push(LspDiagnostic {
            uri: uri.clone(),
            file_path: file_path.clone(),
            severity,
            line,
            col,
            end_line,
            end_col,
            message: message.to_string(),
            source,
            code,
            session_id: Some(session_id.to_string()),
        });
    }

    Some((uri, file_path, out))
}

fn build_initialize_request(root_uri: Option<&str>) -> serde_json::Value {
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "processId": std::process::id(),
            "clientInfo": {
                "name": "Noven IDE",
                "version": env!("CARGO_PKG_VERSION"),
            },
            "rootUri": root_uri,
            "capabilities": {
                "textDocument": {
                    "publishDiagnostics": {
                        "relatedInformation": true,
                    }
                }
            }
        }
    })
}

fn build_initialized_notification() -> serde_json::Value {
    serde_json::json!({
        "jsonrpc": "2.0",
        "method": "initialized",
        "params": {}
    })
}

struct ManagedSession {
    info: LspSessionInfo,
    shutdown_tx: watch::Sender<bool>,
}

#[derive(Default)]
struct SupervisorInner {
    sessions: HashMap<String, ManagedSession>,
    /// Keyed by normalized file path -> diagnostics across active sessions.
    diagnostics_by_file: HashMap<String, Vec<LspDiagnostic>>,
}

#[derive(Clone, Default)]
pub struct LspSupervisor {
    inner: Arc<Mutex<SupervisorInner>>,
}

impl LspSupervisor {
    pub fn new() -> Self {
        Self::default()
    }

    fn update_session_status(
        &self,
        session_id: &str,
        status: LspSessionStatus,
        retry_attempt: u32,
        last_error: Option<String>,
        app: Option<&AppHandle>,
    ) {
        let snapshot = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let total_for_session = guard
                .diagnostics_by_file
                .values()
                .flat_map(|v| v.iter())
                .filter(|d| d.session_id.as_deref() == Some(session_id))
                .count();
            let Some(sess) = guard.sessions.get_mut(session_id) else {
                return;
            };
            sess.info.status = status;
            sess.info.retry_attempt = retry_attempt;
            sess.info.last_error = last_error;
            sess.info.diagnostics_count = total_for_session;
            sess.info.clone()
        };

        if let Some(handle) = app {
            let _ = handle.emit("lsp:status", &snapshot);
        }
    }

    fn apply_file_diagnostics(
        &self,
        session_id: &str,
        uri: String,
        file_path: String,
        incoming: Vec<LspDiagnostic>,
        app: Option<&AppHandle>,
    ) {
        let key = normalize_file_key(&file_path);
        let merged_for_file = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let entry = guard
                .diagnostics_by_file
                .entry(key.clone())
                .or_default();
            entry.retain(|d| d.session_id.as_deref() != Some(session_id));
            entry.extend(incoming.into_iter().map(|mut d| {
                d.session_id = Some(session_id.to_string());
                d
            }));
            let cloned = entry.clone();
            if entry.is_empty() {
                guard.diagnostics_by_file.remove(&key);
            }

            let total_for_session = guard
                .diagnostics_by_file
                .values()
                .flat_map(|v| v.iter())
                .filter(|d| d.session_id.as_deref() == Some(session_id))
                .count();
            if let Some(sess) = guard.sessions.get_mut(session_id) {
                sess.info.diagnostics_count = total_for_session;
            }
            cloned
        };

        if let Some(handle) = app {
            let payload = LspDiagnosticsEvent {
                session_id: session_id.to_string(),
                uri,
                file_path,
                diagnostics: merged_for_file,
            };
            let _ = handle.emit("lsp:diagnostics", &payload);
        }
    }

    pub fn list_sessions(&self) -> Vec<LspSessionInfo> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let mut items: Vec<LspSessionInfo> = guard
            .sessions
            .values()
            .map(|s| s.info.clone())
            .collect();
        items.sort_by(|a, b| a.started_at.cmp(&b.started_at));
        items
    }

    pub fn get_diagnostics(&self, file_path: Option<&str>) -> Vec<LspDiagnostic> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        match file_path.map(str::trim).filter(|s| !s.is_empty()) {
            Some(target) => {
                let key = normalize_file_key(target);
                guard
                    .diagnostics_by_file
                    .get(&key)
                    .cloned()
                    .unwrap_or_default()
            }
            None => {
                let mut all: Vec<LspDiagnostic> = guard
                    .diagnostics_by_file
                    .values()
                    .flat_map(|v| v.iter().cloned())
                    .collect();
                all.sort_by(|a, b| {
                    a.file_path
                        .cmp(&b.file_path)
                        .then_with(|| a.line.cmp(&b.line))
                        .then_with(|| a.col.cmp(&b.col))
                });
                all
            }
        }
    }

    pub fn publish_mock_diagnostics(
        &self,
        session_id: &str,
        uri: &str,
        diagnostics: Vec<LspDiagnostic>,
        app: Option<&AppHandle>,
    ) -> LspDiagnosticsEvent {
        let file_path = uri_to_file_path(uri);
        let normalized: Vec<LspDiagnostic> = diagnostics
            .into_iter()
            .map(|mut d| {
                d.uri = uri.to_string();
                d.file_path = file_path.clone();
                d.session_id = Some(session_id.to_string());
                d
            })
            .collect();

        self.apply_file_diagnostics(session_id, uri.to_string(), file_path.clone(), normalized, app);

        let updated = self.get_diagnostics(Some(&file_path));
        LspDiagnosticsEvent {
            session_id: session_id.to_string(),
            uri: uri.to_string(),
            file_path,
            diagnostics: updated,
        }
    }

    pub fn start_session(
        &self,
        config: LspSessionConfig,
        app: Option<AppHandle>,
    ) -> Result<LspSessionInfo, String> {
        let language = config.language.trim().to_string();
        if language.is_empty() {
            return Err("LSP session language must not be empty".to_string());
        }

        let session_id = config
            .session_id
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("lsp-{}-{}", language.to_ascii_lowercase(), Uuid::new_v4().simple()));

        // Stop any existing session with the same id before replacing it.
        let _ = self.stop_session(&session_id, app.as_ref());

        let (shutdown_tx, shutdown_rx) = watch::channel(false);
        let info = LspSessionInfo {
            session_id: session_id.clone(),
            language,
            transport_kind: config.transport.kind_label().to_string(),
            endpoint: config.transport.endpoint_label(),
            status: LspSessionStatus::Starting,
            retry_attempt: 0,
            last_error: None,
            diagnostics_count: 0,
            started_at: Utc::now().to_rfc3339(),
        };

        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.sessions.insert(
                session_id.clone(),
                ManagedSession {
                    info: info.clone(),
                    shutdown_tx,
                },
            );
        }

        if let Some(ref handle) = app {
            let _ = handle.emit("lsp:status", &info);
        }

        let supervisor = self.clone();
        let transport = config.transport;
        let root_uri = config.root_uri;
        let task_sid = session_id.clone();

        tokio::spawn(async move {
            supervisor
                .run_session_loop(task_sid, transport, root_uri, shutdown_rx, app)
                .await;
        });

        Ok(info)
    }

    pub fn stop_session(&self, session_id: &str, app: Option<&AppHandle>) -> bool {
        let (removed_info, affected_files) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let Some(mut sess) = guard.sessions.remove(session_id) else {
                return false;
            };
            let _ = sess.shutdown_tx.send(true);
            sess.info.status = LspSessionStatus::Stopped;
            sess.info.diagnostics_count = 0;

            let mut affected: Vec<(String, String, Vec<LspDiagnostic>)> = Vec::new();
            let keys: Vec<String> = guard.diagnostics_by_file.keys().cloned().collect();
            for key in keys {
                if let Some(list) = guard.diagnostics_by_file.get_mut(&key) {
                    let before = list.len();
                    let sample_meta = list
                        .first()
                        .map(|d| (d.uri.clone(), d.file_path.clone()));
                    list.retain(|d| d.session_id.as_deref() != Some(session_id));
                    if list.len() != before {
                        if let Some((uri, fp)) = sample_meta {
                            affected.push((uri, fp, list.clone()));
                        }
                    }
                    if list.is_empty() {
                        guard.diagnostics_by_file.remove(&key);
                    }
                }
            }
            (sess.info, affected)
        };

        if let Some(handle) = app {
            for (uri, file_path, diagnostics) in affected_files {
                let _ = handle.emit(
                    "lsp:diagnostics",
                    &LspDiagnosticsEvent {
                        session_id: session_id.to_string(),
                        uri,
                        file_path,
                        diagnostics,
                    },
                );
            }
            let _ = handle.emit("lsp:status", &removed_info);
        }

        true
    }

    async fn run_session_loop(
        self,
        session_id: String,
        transport: LspTransport,
        root_uri: Option<String>,
        mut shutdown_rx: watch::Receiver<bool>,
        app: Option<AppHandle>,
    ) {
        let mut backoff = ReconnectBackoff::godot_default();

        loop {
            if *shutdown_rx.borrow() {
                break;
            }

            let session_result = match transport {
                LspTransport::Tcp { ref host, port } => {
                    self.run_tcp_once(
                        &session_id,
                        host,
                        port,
                        root_uri.as_deref(),
                        &mut shutdown_rx,
                        app.as_ref(),
                        &mut backoff,
                    )
                    .await
                }
                LspTransport::Stdio {
                    ref command,
                    ref args,
                    ref cwd,
                } => {
                    self.run_stdio_once(
                        &session_id,
                        command,
                        args,
                        cwd.as_deref(),
                        root_uri.as_deref(),
                        &mut shutdown_rx,
                        app.as_ref(),
                        &mut backoff,
                    )
                    .await
                }
            };

            if *shutdown_rx.borrow() {
                break;
            }

            let err_msg = session_result.err();
            let Some(delay) = backoff.next_delay() else {
                self.update_session_status(
                    &session_id,
                    LspSessionStatus::Error,
                    backoff.attempt(),
                    err_msg,
                    app.as_ref(),
                );
                break;
            };

            self.update_session_status(
                &session_id,
                LspSessionStatus::Reconnecting,
                backoff.attempt(),
                err_msg,
                app.as_ref(),
            );

            tokio::select! {
                _ = tokio::time::sleep(delay) => {}
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        break;
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_tcp_once(
        &self,
        session_id: &str,
        host: &str,
        port: u16,
        root_uri: Option<&str>,
        shutdown_rx: &mut watch::Receiver<bool>,
        app: Option<&AppHandle>,
        backoff: &mut ReconnectBackoff,
    ) -> Result<(), String> {
        let addr = format!("{host}:{port}");
        let stream = tokio::select! {
            res = TcpStream::connect(&addr) => {
                res.map_err(|e| format!("TCP LSP connect failed ({addr}): {e}"))?
            }
            _ = shutdown_rx.changed() => return Ok(()),
        };
        let _ = stream.set_nodelay(true);

        let (read_half, mut write_half) = stream.into_split();
        let mut reader = BufReader::new(read_half);

        write_lsp_message(&mut write_half, &build_initialize_request(root_uri)).await?;
        write_lsp_message(&mut write_half, &build_initialized_notification()).await?;

        backoff.reset();
        self.update_session_status(session_id, LspSessionStatus::Connected, 0, None, app);

        loop {
            tokio::select! {
                msg_res = read_lsp_message(&mut reader) => {
                    match msg_res? {
                        Some(msg) => {
                            if let Some((uri, file_path, diags)) = parse_publish_diagnostics(&msg, session_id) {
                                self.apply_file_diagnostics(session_id, uri, file_path, diags, app);
                            }
                        }
                        None => return Err(format!("TCP LSP connection closed ({addr})")),
                    }
                }
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        let _ = write_lsp_message(
                            &mut write_half,
                            &serde_json::json!({ "jsonrpc": "2.0", "method": "exit" }),
                        ).await;
                        return Ok(());
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn run_stdio_once(
        &self,
        session_id: &str,
        command: &str,
        args: &[String],
        cwd: Option<&str>,
        root_uri: Option<&str>,
        shutdown_rx: &mut watch::Receiver<bool>,
        app: Option<&AppHandle>,
        backoff: &mut ReconnectBackoff,
    ) -> Result<(), String> {
        let mut cmd = Command::new(command);
        cmd.args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if let Some(dir) = cwd.map(str::trim).filter(|s| !s.is_empty()) {
            cmd.current_dir(dir);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to spawn Stdio LSP '{command}': {e}"))?;

        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Stdio LSP stdin unavailable".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Stdio LSP stdout unavailable".to_string())?;
        let mut reader = BufReader::new(stdout);

        write_lsp_message(&mut stdin, &build_initialize_request(root_uri)).await?;
        write_lsp_message(&mut stdin, &build_initialized_notification()).await?;

        backoff.reset();
        self.update_session_status(session_id, LspSessionStatus::Connected, 0, None, app);

        let loop_res = loop {
            tokio::select! {
                msg_res = read_lsp_message(&mut reader) => {
                    match msg_res {
                        Ok(Some(msg)) => {
                            if let Some((uri, file_path, diags)) = parse_publish_diagnostics(&msg, session_id) {
                                self.apply_file_diagnostics(session_id, uri, file_path, diags, app);
                            }
                        }
                        Ok(None) => break Err(format!("Stdio LSP exited ({command})")),
                        Err(e) => break Err(e),
                    }
                }
                _ = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        let _ = write_lsp_message(
                            &mut stdin,
                            &serde_json::json!({ "jsonrpc": "2.0", "method": "exit" }),
                        ).await;
                        break Ok(());
                    }
                }
            }
        };

        let _ = child.kill().await;
        let _ = child.wait().await;
        loop_res
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn test_content_length_framing_single_partial_coalesced_and_utf8() {
        let msg1 = serde_json::json!({ "jsonrpc": "2.0", "method": "ping", "params": { "text": "zażółć gęślą" } });
        let msg2 = serde_json::json!({ "jsonrpc": "2.0", "id": 2, "result": { "ok": true } });

        let f1 = encode_lsp_message(&msg1).unwrap();
        let f2 = encode_lsp_message(&msg2).unwrap();

        // Partial buffer returns Ok(None) without losing bytes
        let split = f1.len() / 2;
        let mut buf = f1[..split].to_vec();
        assert!(try_decode_lsp_frame(&mut buf).unwrap().is_none());
        assert_eq!(buf.len(), split);

        // Append rest of frame 1 + all of frame 2 (coalesced)
        buf.extend_from_slice(&f1[split..]);
        buf.extend_from_slice(&f2);

        let decoded1 = try_decode_lsp_frame(&mut buf).unwrap().unwrap();
        let decoded2 = try_decode_lsp_frame(&mut buf).unwrap().unwrap();
        assert_eq!(decoded1, msg1);
        assert_eq!(decoded2, msg2);
        assert!(buf.is_empty());

        // Missing Content-Length header returns explicit error
        let mut bad = b"X-Custom: 123\r\n\r\n{}".to_vec();
        assert!(try_decode_lsp_frame(&mut bad).is_err());

        // Invalid non-numeric Content-Length returns error
        assert!(parse_lsp_content_length("Content-Length: abc\r\n").is_err());
    }

    #[test]
    fn test_parse_publish_diagnostics_windows_uri_and_severities() {
        let notification = serde_json::json!({
            "jsonrpc": "2.0",
            "method": "textDocument/publishDiagnostics",
            "params": {
                "uri": "file:///C%3A/Projects/Lightless%20VR/src/Player.gd",
                "diagnostics": [
                    {
                        "range": {
                            "start": { "line": 9, "character": 4 },
                            "end": { "line": 9, "character": 18 }
                        },
                        "severity": 1,
                        "code": "GD0102",
                        "source": "godot",
                        "message": "Undefined identifier 'sonar_pulse'"
                    },
                    {
                        "range": {
                            "start": { "line": 2, "character": 0 },
                            "end": { "line": 2, "character": 10 }
                        },
                        "severity": 2,
                        "code": 42,
                        "source": "gdscript",
                        "message": "Unused variable 'delta'"
                    },
                    {
                        "range": {
                            "start": { "line": 0, "character": 0 },
                            "end": { "line": 0, "character": 5 }
                        },
                        "severity": 3,
                        "message": "Consider adding return type"
                    }
                ]
            }
        });

        let (uri, file_path, diags) =
            parse_publish_diagnostics(&notification, "godot-1").expect("Should parse diagnostics");
        assert!(uri.contains("Player.gd"));
        assert_eq!(file_path, "C:/Projects/Lightless VR/src/Player.gd");
        assert_eq!(diags.len(), 3);

        assert_eq!(diags[0].severity, LspDiagnosticSeverity::Error);
        assert_eq!(diags[0].line, 10);
        assert_eq!(diags[0].col, 5);
        assert_eq!(diags[0].end_line, 10);
        assert_eq!(diags[0].end_col, 19);
        assert_eq!(diags[0].source.as_deref(), Some("godot"));
        assert_eq!(diags[0].code.as_deref(), Some("GD0102"));
        assert_eq!(diags[0].session_id.as_deref(), Some("godot-1"));

        assert_eq!(diags[1].severity, LspDiagnosticSeverity::Warning);
        assert_eq!(diags[1].code.as_deref(), Some("42"));
        assert_eq!(diags[2].severity, LspDiagnosticSeverity::Info);

        // Non-diagnostic messages return None
        let other = serde_json::json!({ "jsonrpc": "2.0", "method": "window/logMessage", "params": {} });
        assert!(parse_publish_diagnostics(&other, "godot-1").is_none());
    }

    #[test]
    fn test_reconnect_backoff_state_machine() {
        let mut bo = ReconnectBackoff::new(1_000, 5_000, Some(4));
        assert_eq!(bo.next_delay(), Some(Duration::from_millis(1_000)));
        assert_eq!(bo.next_delay(), Some(Duration::from_millis(2_000)));
        assert_eq!(bo.next_delay(), Some(Duration::from_millis(4_000)));
        assert_eq!(bo.next_delay(), Some(Duration::from_millis(5_000)));
        assert!(bo.is_exhausted());
        assert_eq!(bo.next_delay(), None);

        bo.reset();
        assert!(!bo.is_exhausted());
        assert_eq!(bo.attempt(), 0);
        assert_eq!(bo.next_delay(), Some(Duration::from_millis(1_000)));
    }

    #[tokio::test]
    async fn test_lsp_supervisor_tcp_session_lifecycle_and_diagnostics() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let server_task = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (read_half, mut write_half) = stream.into_split();
            let mut reader = BufReader::new(read_half);

            let init_msg = read_lsp_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(init_msg["method"], "initialize");

            let _initialized = read_lsp_message(&mut reader).await.unwrap().unwrap();

            // Send initialize response followed by publishDiagnostics notification
            write_lsp_message(
                &mut write_half,
                &serde_json::json!({ "jsonrpc": "2.0", "id": 1, "result": { "capabilities": {} } }),
            )
            .await
            .unwrap();
            write_lsp_message(
                &mut write_half,
                &serde_json::json!({
                    "jsonrpc": "2.0",
                    "method": "textDocument/publishDiagnostics",
                    "params": {
                        "uri": "file:///C:/Game/Enemy.gd",
                        "diagnostics": [{
                            "range": {
                                "start": { "line": 4, "character": 2 },
                                "end": { "line": 4, "character": 12 }
                            },
                            "severity": 1,
                            "source": "godot",
                            "code": "GDS01",
                            "message": "Syntax error in _physics_process"
                        }]
                    }
                }),
            )
            .await
            .unwrap();

            // Keep connection alive until client sends exit
            let _ = read_lsp_message(&mut reader).await;
        });

        let supervisor = LspSupervisor::new();
        let info = supervisor
            .start_session(
                LspSessionConfig {
                    session_id: Some("godot-test".to_string()),
                    language: "gdscript".to_string(),
                    root_uri: Some("file:///C:/Game".to_string()),
                    transport: LspTransport::Tcp {
                        host: "127.0.0.1".to_string(),
                        port,
                    },
                },
                None,
            )
            .unwrap();
        assert_eq!(info.session_id, "godot-test");
        assert_eq!(info.transport_kind, "tcp");

        // Wait briefly for handshake & publishDiagnostics delivery
        let mut received = Vec::new();
        for _ in 0..40 {
            received = supervisor.get_diagnostics(Some("C:/Game/Enemy.gd"));
            if !received.is_empty() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        assert_eq!(received.len(), 1);
        assert_eq!(received[0].line, 5);
        assert_eq!(received[0].col, 3);
        assert_eq!(received[0].severity, LspDiagnosticSeverity::Error);

        let sessions = supervisor.list_sessions();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].status, LspSessionStatus::Connected);
        assert_eq!(sessions[0].diagnostics_count, 1);

        // Stop session cleanly -> removes session and its diagnostics
        assert!(supervisor.stop_session("godot-test", None));
        assert!(!supervisor.stop_session("godot-test", None));
        assert!(supervisor.list_sessions().is_empty());
        assert!(supervisor.get_diagnostics(None).is_empty());

        let _ = server_task.await;
    }

    #[test]
    fn test_publish_mock_diagnostics_and_per_file_filter() {
        let supervisor = LspSupervisor::new();
        supervisor.publish_mock_diagnostics(
            "mock-godot",
            "file:///C:/Game/Audio.cs",
            vec![LspDiagnostic {
                uri: String::new(),
                file_path: String::new(),
                severity: LspDiagnosticSeverity::Warning,
                line: 12,
                col: 1,
                end_line: 12,
                end_col: 10,
                message: "CS0168: Unused variable".to_string(),
                source: Some("csharp".to_string()),
                code: Some("CS0168".to_string()),
                session_id: None,
            }],
            None,
        );

        assert_eq!(supervisor.get_diagnostics(None).len(), 1);
        assert_eq!(supervisor.get_diagnostics(Some("C:/Game/Audio.cs")).len(), 1);
        assert!(supervisor.get_diagnostics(Some("C:/Game/Other.cs")).is_empty());
    }
}
