use crate::lsp::{encode_lsp_message, parse_lsp_content_length, try_decode_lsp_frame};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

pub const DEFAULT_GODOT_DAP_HOST: &str = "127.0.0.1";
pub const DEFAULT_GODOT_DAP_PORT: u16 = 6006;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum DapTransport {
    Stdio {
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        cwd: Option<String>,
    },
    Tcp {
        #[serde(default = "default_dap_tcp_host")]
        host: String,
        #[serde(default = "default_dap_tcp_port")]
        port: u16,
    },
}

fn default_dap_tcp_host() -> String {
    DEFAULT_GODOT_DAP_HOST.to_string()
}

fn default_dap_tcp_port() -> u16 {
    DEFAULT_GODOT_DAP_PORT
}

impl DapTransport {
    pub fn kind_label(&self) -> &'static str {
        match self {
            DapTransport::Stdio { .. } => "stdio",
            DapTransport::Tcp { .. } => "tcp",
        }
    }

    pub fn endpoint_label(&self) -> String {
        match self {
            DapTransport::Stdio { command, args, .. } => {
                if args.is_empty() {
                    command.clone()
                } else {
                    format!("{command} {}", args.join(" "))
                }
            }
            DapTransport::Tcp { host, port } => format!("{host}:{port}"),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DapSessionConfig {
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default = "default_session_name")]
    pub name: String,
    pub adapter: String,
    #[serde(default)]
    pub program: Option<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    pub transport: DapTransport,
}

fn default_session_name() -> String {
    "Debug Session".to_string()
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DapSessionStatus {
    Starting,
    Running,
    Stopped,
    Terminated,
    Error,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DapStepAction {
    Continue,
    Next,
    StepIn,
    StepOut,
}

impl DapStepAction {
    pub fn command_name(&self) -> &'static str {
        match self {
            DapStepAction::Continue => "continue",
            DapStepAction::Next => "next",
            DapStepAction::StepIn => "stepIn",
            DapStepAction::StepOut => "stepOut",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapSessionInfo {
    pub session_id: String,
    pub name: String,
    pub adapter: String,
    pub transport_kind: String,
    pub endpoint: String,
    pub status: DapSessionStatus,
    #[serde(default)]
    pub last_error: Option<String>,
    pub started_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapBreakpoint {
    pub file_path: String,
    /// 1-based line number.
    pub line: u32,
    #[serde(default = "default_true")]
    pub verified: bool,
    #[serde(default)]
    pub condition: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapStackFrame {
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub file_path: Option<String>,
    /// 1-based line number.
    pub line: u32,
    /// 1-based column number.
    pub column: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapVariable {
    pub name: String,
    pub value: String,
    #[serde(default)]
    pub var_type: Option<String>,
    #[serde(default)]
    pub variables_reference: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapOutputEvent {
    pub session_id: String,
    pub category: String,
    pub output: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DapStateSnapshot {
    #[serde(default)]
    pub session_id: Option<String>,
    pub status: DapSessionStatus,
    #[serde(default)]
    pub active_thread_id: Option<i64>,
    #[serde(default)]
    pub stop_reason: Option<String>,
    #[serde(default)]
    pub active_frame: Option<DapStackFrame>,
    #[serde(default)]
    pub call_stack: Vec<DapStackFrame>,
    #[serde(default)]
    pub variables: Vec<DapVariable>,
    #[serde(default)]
    pub breakpoints: HashMap<String, Vec<DapBreakpoint>>,
    #[serde(default)]
    pub last_error: Option<String>,
}

impl Default for DapStateSnapshot {
    fn default() -> Self {
        Self {
            session_id: None,
            status: DapSessionStatus::Terminated,
            active_thread_id: None,
            stop_reason: None,
            active_frame: None,
            call_stack: Vec::new(),
            variables: Vec::new(),
            breakpoints: HashMap::new(),
            last_error: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DapParsedEvent {
    Initialized,
    Stopped {
        reason: String,
        thread_id: Option<i64>,
    },
    Continued {
        thread_id: Option<i64>,
    },
    Output {
        category: String,
        output: String,
    },
    Terminated,
    Exited {
        exit_code: Option<i64>,
    },
}

/// Normalizes file paths for consistent breakpoint map keys across platforms.
pub fn normalize_dap_file_key(path: &str) -> String {
    let norm = path.trim().replace('\\', "/");
    if cfg!(windows) {
        norm.to_ascii_lowercase()
    } else {
        norm
    }
}

/// Encodes a DAP JSON message using standard `Content-Length` framing.
pub fn encode_dap_message(payload: &serde_json::Value) -> Result<Vec<u8>, String> {
    encode_lsp_message(payload)
}

/// Parses `Content-Length` from a DAP header block.
pub fn parse_dap_content_length(header_block: &str) -> Result<usize, String> {
    parse_lsp_content_length(header_block)
}

/// Incrementally decodes a single DAP frame from a byte buffer.
pub fn try_decode_dap_frame(buffer: &mut Vec<u8>) -> Result<Option<serde_json::Value>, String> {
    try_decode_lsp_frame(buffer)
}

pub fn build_dap_request(
    seq: u64,
    command: &str,
    arguments: Option<serde_json::Value>,
) -> serde_json::Value {
    let mut obj = serde_json::json!({
        "seq": seq,
        "type": "request",
        "command": command,
    });
    if let Some(args) = arguments {
        obj["arguments"] = args;
    }
    obj
}

pub fn build_dap_initialize_request(seq: u64, adapter_id: &str) -> serde_json::Value {
    build_dap_request(
        seq,
        "initialize",
        Some(serde_json::json!({
            "clientID": "noven-ide",
            "clientName": "Noven IDE",
            "adapterID": adapter_id,
            "linesStartAt1": true,
            "columnsStartAt1": true,
            "pathFormat": "path",
            "supportsVariableType": true,
        })),
    )
}

pub fn build_dap_set_breakpoints_request(
    seq: u64,
    file_path: &str,
    breakpoints: &[DapBreakpoint],
) -> serde_json::Value {
    let bp_array: Vec<serde_json::Value> = breakpoints
        .iter()
        .map(|bp| {
            let mut item = serde_json::json!({ "line": bp.line });
            if let Some(ref cond) = bp.condition {
                if !cond.trim().is_empty() {
                    item["condition"] = serde_json::Value::String(cond.clone());
                }
            }
            item
        })
        .collect();

    build_dap_request(
        seq,
        "setBreakpoints",
        Some(serde_json::json!({
            "source": { "path": file_path },
            "breakpoints": bp_array,
        })),
    )
}

pub fn build_dap_step_request(
    seq: u64,
    action: DapStepAction,
    thread_id: i64,
) -> serde_json::Value {
    build_dap_request(
        seq,
        action.command_name(),
        Some(serde_json::json!({ "threadId": thread_id })),
    )
}

pub fn parse_dap_event(msg: &serde_json::Value) -> Option<DapParsedEvent> {
    if msg.get("type").and_then(|v| v.as_str()) != Some("event") {
        return None;
    }
    let event = msg.get("event")?.as_str()?;
    let body = msg.get("body");

    match event {
        "initialized" => Some(DapParsedEvent::Initialized),
        "stopped" => Some(DapParsedEvent::Stopped {
            reason: body
                .and_then(|b| b.get("reason"))
                .and_then(|v| v.as_str())
                .unwrap_or("breakpoint")
                .to_string(),
            thread_id: body
                .and_then(|b| b.get("threadId"))
                .and_then(|v| v.as_i64()),
        }),
        "continued" => Some(DapParsedEvent::Continued {
            thread_id: body
                .and_then(|b| b.get("threadId"))
                .and_then(|v| v.as_i64()),
        }),
        "output" => Some(DapParsedEvent::Output {
            category: body
                .and_then(|b| b.get("category"))
                .and_then(|v| v.as_str())
                .unwrap_or("console")
                .to_string(),
            output: body
                .and_then(|b| b.get("output"))
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
        }),
        "terminated" => Some(DapParsedEvent::Terminated),
        "exited" => Some(DapParsedEvent::Exited {
            exit_code: body
                .and_then(|b| b.get("exitCode"))
                .and_then(|v| v.as_i64()),
        }),
        _ => None,
    }
}

pub fn parse_dap_stack_trace_response(msg: &serde_json::Value) -> Option<Vec<DapStackFrame>> {
    if msg.get("type").and_then(|v| v.as_str()) != Some("response") {
        return None;
    }
    if msg.get("command").and_then(|v| v.as_str()) != Some("stackTrace") {
        return None;
    }
    if msg.get("success").and_then(|v| v.as_bool()) == Some(false) {
        return Some(Vec::new());
    }
    let frames = msg
        .get("body")
        .and_then(|b| b.get("stackFrames"))
        .and_then(|v| v.as_array())?;

    Some(
        frames
            .iter()
            .filter_map(|f| {
                let id = f.get("id")?.as_i64()?;
                let name = f.get("name")?.as_str()?.to_string();
                let file_path = f
                    .get("source")
                    .and_then(|s| s.get("path"))
                    .and_then(|v| v.as_str())
                    .map(ToString::to_string);
                let line = f.get("line").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
                let column = f.get("column").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
                Some(DapStackFrame {
                    id,
                    name,
                    file_path,
                    line,
                    column,
                })
            })
            .collect(),
    )
}

pub fn parse_dap_scopes_first_var_ref(msg: &serde_json::Value) -> Option<i64> {
    if msg.get("type").and_then(|v| v.as_str()) != Some("response") {
        return None;
    }
    if msg.get("command").and_then(|v| v.as_str()) != Some("scopes") {
        return None;
    }
    if msg.get("success").and_then(|v| v.as_bool()) == Some(false) {
        return None;
    }
    let scopes = msg
        .get("body")
        .and_then(|b| b.get("scopes"))
        .and_then(|v| v.as_array())?;

    for scope in scopes {
        let var_ref = scope
            .get("variablesReference")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        if var_ref > 0 {
            return Some(var_ref);
        }
    }
    None
}

pub fn parse_dap_variables_response(msg: &serde_json::Value) -> Option<Vec<DapVariable>> {
    if msg.get("type").and_then(|v| v.as_str()) != Some("response") {
        return None;
    }
    if msg.get("command").and_then(|v| v.as_str()) != Some("variables") {
        return None;
    }
    if msg.get("success").and_then(|v| v.as_bool()) == Some(false) {
        return Some(Vec::new());
    }
    let vars = msg
        .get("body")
        .and_then(|b| b.get("variables"))
        .and_then(|v| v.as_array())?;

    Some(
        vars.iter()
            .filter_map(|v| {
                let name = v.get("name")?.as_str()?.to_string();
                let value = v.get("value")?.as_str()?.to_string();
                let var_type = v.get("type").and_then(|t| t.as_str()).map(ToString::to_string);
                let variables_reference = v
                    .get("variablesReference")
                    .and_then(|n| n.as_i64())
                    .unwrap_or(0);
                Some(DapVariable {
                    name,
                    value,
                    var_type,
                    variables_reference,
                })
            })
            .collect(),
    )
}

pub fn parse_dap_set_breakpoints_response(
    msg: &serde_json::Value,
    file_path: &str,
) -> Option<Vec<DapBreakpoint>> {
    if msg.get("type").and_then(|v| v.as_str()) != Some("response") {
        return None;
    }
    if msg.get("command").and_then(|v| v.as_str()) != Some("setBreakpoints") {
        return None;
    }
    let bps = msg
        .get("body")
        .and_then(|b| b.get("breakpoints"))
        .and_then(|v| v.as_array())?;

    Some(
        bps.iter()
            .enumerate()
            .map(|(idx, bp)| {
                let line = bp
                    .get("line")
                    .and_then(|v| v.as_u64())
                    .unwrap_or((idx + 1) as u64) as u32;
                let verified = bp.get("verified").and_then(|v| v.as_bool()).unwrap_or(false);
                DapBreakpoint {
                    file_path: file_path.to_string(),
                    line,
                    verified,
                    condition: None,
                }
            })
            .collect(),
    )
}

async fn read_dap_message<R: AsyncBufRead + Unpin>(
    reader: &mut R,
) -> Result<Option<serde_json::Value>, String> {
    let mut header_block = String::new();
    let mut line = String::new();

    loop {
        line.clear();
        let bytes = reader
            .read_line(&mut line)
            .await
            .map_err(|e| format!("DAP read header error: {e}"))?;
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

    let content_len = parse_dap_content_length(&header_block)?;
    let mut body = vec![0u8; content_len];
    reader
        .read_exact(&mut body)
        .await
        .map_err(|e| format!("DAP read body error: {e}"))?;

    let msg: serde_json::Value =
        serde_json::from_slice(&body).map_err(|e| format!("DAP invalid JSON payload: {e}"))?;
    Ok(Some(msg))
}

async fn write_dap_message<W: AsyncWrite + Unpin>(
    writer: &mut W,
    payload: &serde_json::Value,
) -> Result<(), String> {
    let frame = encode_dap_message(payload)?;
    writer
        .write_all(&frame)
        .await
        .map_err(|e| format!("DAP write error: {e}"))?;
    writer
        .flush()
        .await
        .map_err(|e| format!("DAP flush error: {e}"))?;
    Ok(())
}

struct ActiveSessionHandle {
    info: DapSessionInfo,
    stop_tx: watch::Sender<bool>,
    outbound_tx: mpsc::UnboundedSender<serde_json::Value>,
}

struct DapBridgeInner {
    sessions: HashMap<String, ActiveSessionHandle>,
    state: DapStateSnapshot,
    outputs: Vec<DapOutputEvent>,
    seq: AtomicU64,
}

const MAX_OUTPUT_HISTORY: usize = 300;

#[derive(Clone)]
pub struct DapBridge {
    inner: Arc<Mutex<DapBridgeInner>>,
}

impl Default for DapBridge {
    fn default() -> Self {
        Self::new()
    }
}

impl DapBridge {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(DapBridgeInner {
                sessions: HashMap::new(),
                state: DapStateSnapshot::default(),
                outputs: Vec::new(),
                seq: AtomicU64::new(1),
            })),
        }
    }

    fn next_seq(&self) -> u64 {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.seq.fetch_add(1, Ordering::Relaxed)
    }

    fn emit_state(&self, app: Option<&AppHandle>) {
        if let Some(handle) = app {
            let snapshot = self.get_state();
            let _ = handle.emit("dap:state", &snapshot);
        }
    }

    fn emit_output(&self, app: Option<&AppHandle>, entry: &DapOutputEvent) {
        if let Some(handle) = app {
            let _ = handle.emit("dap:output", entry);
        }
    }

    pub fn list_sessions(&self) -> Vec<DapSessionInfo> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let mut out: Vec<DapSessionInfo> =
            guard.sessions.values().map(|h| h.info.clone()).collect();
        out.sort_by(|a, b| a.session_id.cmp(&b.session_id));
        out
    }

    pub fn get_state(&self) -> DapStateSnapshot {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.state.clone()
    }

    pub fn get_outputs(&self) -> Vec<DapOutputEvent> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.outputs.clone()
    }

    pub fn apply_mock_state(
        &self,
        snapshot: DapStateSnapshot,
        app: Option<&AppHandle>,
    ) -> DapStateSnapshot {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.state = snapshot.clone();
        }
        self.emit_state(app);
        snapshot
    }

    fn record_output(&self, session_id: &str, category: String, output: String, app: Option<&AppHandle>) {
        let entry = DapOutputEvent {
            session_id: session_id.to_string(),
            category,
            output,
            timestamp: Utc::now().to_rfc3339(),
        };
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.outputs.push(entry.clone());
            if guard.outputs.len() > MAX_OUTPUT_HISTORY {
                let drop_count = guard.outputs.len() - MAX_OUTPUT_HISTORY;
                guard.outputs.drain(..drop_count);
            }
        }
        self.emit_output(app, &entry);
    }

    fn update_session_status(
        &self,
        session_id: &str,
        status: DapSessionStatus,
        last_error: Option<String>,
        app: Option<&AppHandle>,
    ) {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(handle) = guard.sessions.get_mut(session_id) {
                handle.info.status = status;
                handle.info.last_error = last_error.clone();
            }
            if guard.state.session_id.as_deref() == Some(session_id) || guard.state.session_id.is_none()
            {
                guard.state.session_id = Some(session_id.to_string());
                guard.state.status = status;
                guard.state.last_error = last_error;
                if matches!(status, DapSessionStatus::Running | DapSessionStatus::Terminated | DapSessionStatus::Error) {
                    guard.state.active_frame = None;
                    guard.state.call_stack.clear();
                    guard.state.variables.clear();
                    guard.state.stop_reason = None;
                }
            }
        }
        self.emit_state(app);
    }

    pub fn set_breakpoints(
        &self,
        file_path: &str,
        lines: Vec<u32>,
        app: Option<&AppHandle>,
    ) -> Vec<DapBreakpoint> {
        let mut unique_lines = lines;
        unique_lines.sort_unstable();
        unique_lines.dedup();
        let bps: Vec<DapBreakpoint> = unique_lines
            .into_iter()
            .filter(|l| *l > 0)
            .map(|line| DapBreakpoint {
                file_path: file_path.to_string(),
                line,
                verified: true,
                condition: None,
            })
            .collect();

        let key = normalize_dap_file_key(file_path);
        let active_senders: Vec<mpsc::UnboundedSender<serde_json::Value>> = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if bps.is_empty() {
                guard.state.breakpoints.remove(&key);
            } else {
                guard.state.breakpoints.insert(key, bps.clone());
            }
            guard
                .sessions
                .values()
                .filter(|h| {
                    matches!(
                        h.info.status,
                        DapSessionStatus::Starting | DapSessionStatus::Running | DapSessionStatus::Stopped
                    )
                })
                .map(|h| h.outbound_tx.clone())
                .collect()
        };

        for tx in active_senders {
            let seq = self.next_seq();
            let req = build_dap_set_breakpoints_request(seq, file_path, &bps);
            let _ = tx.send(req);
        }

        self.emit_state(app);
        bps
    }

    pub fn step_action(
        &self,
        session_id: Option<&str>,
        action: DapStepAction,
        app: Option<&AppHandle>,
    ) -> Result<bool, String> {
        let (target_sid, thread_id, tx) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            let sid = session_id
                .map(ToString::to_string)
                .or_else(|| guard.state.session_id.clone())
                .ok_or_else(|| "No active DAP session".to_string())?;
            let tid = guard.state.active_thread_id.unwrap_or(1);
            let tx = {
                let Some(handle) = guard.sessions.get_mut(&sid) else {
                    return Err(format!("DAP session not found: {sid}"));
                };
                handle.info.status = DapSessionStatus::Running;
                handle.outbound_tx.clone()
            };
            guard.state.status = DapSessionStatus::Running;
            guard.state.stop_reason = None;
            guard.state.active_frame = None;
            guard.state.call_stack.clear();
            guard.state.variables.clear();
            (sid, tid, tx)
        };

        let seq = self.next_seq();
        let req = build_dap_step_request(seq, action, thread_id);
        let sent = tx.send(req).is_ok();
        if !sent {
            self.update_session_status(
                &target_sid,
                DapSessionStatus::Error,
                Some("DAP transport channel closed".to_string()),
                app,
            );
            return Err("DAP transport channel closed".to_string());
        }
        self.emit_state(app);
        Ok(true)
    }

    pub fn stop_session(&self, session_id: &str, app: Option<&AppHandle>) -> bool {
        let handle = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.sessions.remove(session_id)
        };

        if let Some(h) = handle {
            let disconnect_seq = self.next_seq();
            let _ = h.outbound_tx.send(build_dap_request(
                disconnect_seq,
                "disconnect",
                Some(serde_json::json!({ "terminateDebuggee": true })),
            ));
            let _ = h.stop_tx.send(true);
            {
                let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                if guard.state.session_id.as_deref() == Some(session_id) {
                    guard.state.status = DapSessionStatus::Terminated;
                    guard.state.active_thread_id = None;
                    guard.state.stop_reason = None;
                    guard.state.active_frame = None;
                    guard.state.call_stack.clear();
                    guard.state.variables.clear();
                }
            }
            self.emit_state(app);
            true
        } else {
            false
        }
    }

    pub fn start_session(
        &self,
        config: DapSessionConfig,
        app: Option<AppHandle>,
    ) -> Result<DapSessionInfo, String> {
        if config.adapter.trim().is_empty() {
            return Err("DAP adapter identifier cannot be empty".to_string());
        }

        let session_id = config
            .session_id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("dap-{}-{}", config.adapter, Uuid::new_v4().simple()));

        let info = DapSessionInfo {
            session_id: session_id.clone(),
            name: config.name.clone(),
            adapter: config.adapter.clone(),
            transport_kind: config.transport.kind_label().to_string(),
            endpoint: config.transport.endpoint_label(),
            status: DapSessionStatus::Starting,
            last_error: None,
            started_at: Utc::now().to_rfc3339(),
        };

        let (stop_tx, stop_rx) = watch::channel(false);
        let (outbound_tx, outbound_rx) = mpsc::unbounded_channel::<serde_json::Value>();

        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(prev) = guard.sessions.remove(&session_id) {
                let _ = prev.stop_tx.send(true);
            }
            guard.sessions.insert(
                session_id.clone(),
                ActiveSessionHandle {
                    info: info.clone(),
                    stop_tx,
                    outbound_tx: outbound_tx.clone(),
                },
            );
            guard.state.session_id = Some(session_id.clone());
            guard.state.status = DapSessionStatus::Starting;
            guard.state.last_error = None;
            guard.state.active_frame = None;
            guard.state.call_stack.clear();
            guard.state.variables.clear();
        }

        self.emit_state(app.as_ref());

        let bridge = self.clone();
        let worker_info = info.clone();
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            rt.spawn(async move {
                bridge
                    .run_session_worker(worker_info, config, outbound_tx, outbound_rx, stop_rx, app)
                    .await;
            });
        } else {
            self.update_session_status(
                &session_id,
                DapSessionStatus::Error,
                Some("No active Tokio runtime to start DAP session".to_string()),
                app.as_ref(),
            );
        }

        Ok(info)
    }

    async fn run_session_worker(
        self,
        info: DapSessionInfo,
        config: DapSessionConfig,
        outbound_tx: mpsc::UnboundedSender<serde_json::Value>,
        outbound_rx: mpsc::UnboundedReceiver<serde_json::Value>,
        mut stop_rx: watch::Receiver<bool>,
        app: Option<AppHandle>,
    ) {
        let sid = info.session_id.clone();
        let result = match config.transport {
            DapTransport::Tcp { host, port } => {
                let addr = format!("{host}:{port}");
                match TcpStream::connect(&addr).await {
                    Ok(stream) => {
                        let (r, w) = stream.into_split();
                        self.drive_dap_stream(
                            &sid,
                            &config.adapter,
                            config.program.as_deref(),
                            BufReader::new(r),
                            w,
                            outbound_tx,
                            outbound_rx,
                            &mut stop_rx,
                            app.as_ref(),
                        )
                        .await
                    }
                    Err(e) => Err(format!("DAP TCP connect failed ({addr}): {e}")),
                }
            }
            DapTransport::Stdio { command, args, cwd } => {
                let mut cmd = Command::new(&command);
                cmd.args(&args)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());
                if let Some(dir) = cwd.as_deref().or(config.cwd.as_deref()) {
                    if !dir.trim().is_empty() {
                        cmd.current_dir(dir);
                    }
                }
                #[cfg(windows)]
                {
                    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
                    cmd.creation_flags(CREATE_NO_WINDOW);
                }

                match cmd.spawn() {
                    Ok(mut child) => {
                        let Some(stdout) = child.stdout.take() else {
                            return;
                        };
                        let Some(stdin) = child.stdin.take() else {
                            return;
                        };
                        let res = self
                            .drive_dap_stream(
                                &sid,
                                &config.adapter,
                                config.program.as_deref(),
                                BufReader::new(stdout),
                                stdin,
                                outbound_tx,
                                outbound_rx,
                                &mut stop_rx,
                                app.as_ref(),
                            )
                            .await;
                        let _ = child.kill().await;
                        res
                    }
                    Err(e) => Err(format!("Failed to spawn DAP adapter '{command}': {e}")),
                }
            }
        };

        if *stop_rx.borrow() {
            self.update_session_status(&sid, DapSessionStatus::Terminated, None, app.as_ref());
            return;
        }

        match result {
            Ok(()) => {
                self.update_session_status(&sid, DapSessionStatus::Terminated, None, app.as_ref());
            }
            Err(err) => {
                self.record_output(&sid, "stderr".to_string(), format!("{err}\n"), app.as_ref());
                self.update_session_status(
                    &sid,
                    DapSessionStatus::Error,
                    Some(err),
                    app.as_ref(),
                );
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn drive_dap_stream<R, W>(
        &self,
        session_id: &str,
        adapter_id: &str,
        program: Option<&str>,
        mut reader: R,
        mut writer: W,
        outbound_tx: mpsc::UnboundedSender<serde_json::Value>,
        mut outbound_rx: mpsc::UnboundedReceiver<serde_json::Value>,
        stop_rx: &mut watch::Receiver<bool>,
        app: Option<&AppHandle>,
    ) -> Result<(), String>
    where
        R: AsyncBufRead + Unpin,
        W: AsyncWrite + Unpin,
    {
        let init_req = build_dap_initialize_request(self.next_seq(), adapter_id);
        write_dap_message(&mut writer, &init_req).await?;
        self.update_session_status(session_id, DapSessionStatus::Running, None, app);

        let mut breakpoints_synced = false;
        let mut launched = false;

        loop {
            tokio::select! {
                _ = stop_rx.changed() => {
                    if *stop_rx.borrow() {
                        return Ok(());
                    }
                }
                maybe_out = outbound_rx.recv() => {
                    if let Some(msg) = maybe_out {
                        write_dap_message(&mut writer, &msg).await?;
                    }
                }
                incoming = read_dap_message(&mut reader) => {
                    let Some(msg) = incoming? else {
                        return Ok(());
                    };
                    self.handle_incoming_message(
                        session_id,
                        program,
                        &msg,
                        &outbound_tx,
                        &mut breakpoints_synced,
                        &mut launched,
                        app,
                    );
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn handle_incoming_message(
        &self,
        session_id: &str,
        program: Option<&str>,
        msg: &serde_json::Value,
        outbound_tx: &mpsc::UnboundedSender<serde_json::Value>,
        breakpoints_synced: &mut bool,
        launched: &mut bool,
        app: Option<&AppHandle>,
    ) {
        if let Some(ev) = parse_dap_event(msg) {
            match ev {
                DapParsedEvent::Initialized => {
                    if !*breakpoints_synced {
                        *breakpoints_synced = true;
                        let bp_groups: Vec<(String, Vec<DapBreakpoint>)> = {
                            let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                            guard
                                .state
                                .breakpoints
                                .values()
                                .filter(|list| !list.is_empty())
                                .map(|list| (list[0].file_path.clone(), list.clone()))
                                .collect()
                        };
                        for (file_path, list) in bp_groups {
                            let _ = outbound_tx.send(build_dap_set_breakpoints_request(
                                self.next_seq(),
                                &file_path,
                                &list,
                            ));
                        }
                        let _ = outbound_tx.send(build_dap_request(
                            self.next_seq(),
                            "configurationDone",
                            None,
                        ));
                    }
                }
                DapParsedEvent::Stopped { reason, thread_id } => {
                    let tid = thread_id.unwrap_or(1);
                    {
                        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(h) = guard.sessions.get_mut(session_id) {
                            h.info.status = DapSessionStatus::Stopped;
                        }
                        guard.state.session_id = Some(session_id.to_string());
                        guard.state.status = DapSessionStatus::Stopped;
                        guard.state.active_thread_id = Some(tid);
                        guard.state.stop_reason = Some(reason);
                    }
                    self.emit_state(app);
                    let _ = outbound_tx.send(build_dap_request(
                        self.next_seq(),
                        "stackTrace",
                        Some(serde_json::json!({
                            "threadId": tid,
                            "startFrame": 0,
                            "levels": 20,
                        })),
                    ));
                }
                DapParsedEvent::Continued { .. } => {
                    self.update_session_status(session_id, DapSessionStatus::Running, None, app);
                }
                DapParsedEvent::Output { category, output } => {
                    self.record_output(session_id, category, output, app);
                }
                DapParsedEvent::Terminated | DapParsedEvent::Exited { .. } => {
                    self.update_session_status(session_id, DapSessionStatus::Terminated, None, app);
                }
            }
            return;
        }

        if msg.get("type").and_then(|v| v.as_str()) == Some("response") {
            let cmd = msg.get("command").and_then(|v| v.as_str()).unwrap_or("");
            if cmd == "initialize" && !*launched {
                *launched = true;
                if let Some(prog) = program {
                    let _ = outbound_tx.send(build_dap_request(
                        self.next_seq(),
                        "launch",
                        Some(serde_json::json!({ "program": prog })),
                    ));
                }
                return;
            }
            if let Some(frames) = parse_dap_stack_trace_response(msg) {
                let first_frame_id = frames.first().map(|f| f.id);
                {
                    let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                    guard.state.active_frame = frames.first().cloned();
                    guard.state.call_stack = frames;
                }
                self.emit_state(app);
                if let Some(fid) = first_frame_id {
                    let _ = outbound_tx.send(build_dap_request(
                        self.next_seq(),
                        "scopes",
                        Some(serde_json::json!({ "frameId": fid })),
                    ));
                }
                return;
            }
            if let Some(var_ref) = parse_dap_scopes_first_var_ref(msg) {
                let _ = outbound_tx.send(build_dap_request(
                    self.next_seq(),
                    "variables",
                    Some(serde_json::json!({ "variablesReference": var_ref })),
                ));
                return;
            }
            if let Some(vars) = parse_dap_variables_response(msg) {
                {
                    let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                    guard.state.variables = vars;
                }
                self.emit_state(app);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn test_dap_frame_encode_and_incremental_decode() {
        let payload = build_dap_initialize_request(1, "godot");
        let frame = encode_dap_message(&payload).unwrap();
        let split = frame.len() / 2;

        let mut buf = frame[..split].to_vec();
        assert!(try_decode_dap_frame(&mut buf).unwrap().is_none());
        assert_eq!(buf.len(), split);

        buf.extend_from_slice(&frame[split..]);
        let decoded = try_decode_dap_frame(&mut buf).unwrap().unwrap();
        assert_eq!(decoded["command"], "initialize");
        assert_eq!(decoded["arguments"]["adapterID"], "godot");
        assert!(buf.is_empty());
    }

    #[test]
    fn test_parse_dap_events_stopped_output_terminated() {
        let stopped = serde_json::json!({
            "seq": 5,
            "type": "event",
            "event": "stopped",
            "body": { "reason": "breakpoint", "threadId": 42 }
        });
        assert_eq!(
            parse_dap_event(&stopped),
            Some(DapParsedEvent::Stopped {
                reason: "breakpoint".to_string(),
                thread_id: Some(42),
            })
        );

        let output = serde_json::json!({
            "seq": 6,
            "type": "event",
            "event": "output",
            "body": { "category": "stdout", "output": "Player spawned\n" }
        });
        assert_eq!(
            parse_dap_event(&output),
            Some(DapParsedEvent::Output {
                category: "stdout".to_string(),
                output: "Player spawned\n".to_string(),
            })
        );

        let terminated = serde_json::json!({
            "seq": 7,
            "type": "event",
            "event": "terminated"
        });
        assert_eq!(
            parse_dap_event(&terminated),
            Some(DapParsedEvent::Terminated)
        );
    }

    #[test]
    fn test_parse_stack_trace_scopes_variables_and_breakpoints() {
        let stack_resp = serde_json::json!({
            "seq": 10,
            "type": "response",
            "command": "stackTrace",
            "success": true,
            "body": {
                "stackFrames": [
                    {
                        "id": 101,
                        "name": "Player._Ready",
                        "source": { "path": "C:/Proj/Player.cs" },
                        "line": 24,
                        "column": 5
                    }
                ]
            }
        });
        let frames = parse_dap_stack_trace_response(&stack_resp).unwrap();
        assert_eq!(frames.len(), 1);
        assert_eq!(frames[0].name, "Player._Ready");
        assert_eq!(frames[0].line, 24);

        let scopes_resp = serde_json::json!({
            "seq": 11,
            "type": "response",
            "command": "scopes",
            "success": true,
            "body": {
                "scopes": [
                    { "name": "Locals", "variablesReference": 7 }
                ]
            }
        });
        assert_eq!(parse_dap_scopes_first_var_ref(&scopes_resp), Some(7));

        let vars_resp = serde_json::json!({
            "seq": 12,
            "type": "response",
            "command": "variables",
            "success": true,
            "body": {
                "variables": [
                    { "name": "hp", "value": "100", "type": "int", "variablesReference": 0 }
                ]
            }
        });
        let vars = parse_dap_variables_response(&vars_resp).unwrap();
        assert_eq!(vars.len(), 1);
        assert_eq!(vars[0].name, "hp");
        assert_eq!(vars[0].value, "100");

        let bp_resp = serde_json::json!({
            "seq": 13,
            "type": "response",
            "command": "setBreakpoints",
            "success": true,
            "body": {
                "breakpoints": [
                    { "line": 24, "verified": true }
                ]
            }
        });
        let bps = parse_dap_set_breakpoints_response(&bp_resp, "C:/Proj/Player.cs").unwrap();
        assert_eq!(bps.len(), 1);
        assert!(bps[0].verified);
        assert_eq!(bps[0].line, 24);
    }

    #[test]
    fn test_breakpoint_sync_and_mock_state_transitions() {
        let bridge = DapBridge::new();
        let bps = bridge.set_breakpoints("C:/Proj/Main.cs", vec![18, 5, 18, 0], None);
        assert_eq!(bps.len(), 2);
        assert_eq!(bps[0].line, 5);
        assert_eq!(bps[1].line, 18);

        let key = normalize_dap_file_key("C:/Proj/Main.cs");
        let state = bridge.get_state();
        assert_eq!(state.breakpoints.get(&key).map(|v| v.len()), Some(2));

        let updated = bridge.apply_mock_state(
            DapStateSnapshot {
                session_id: Some("mock-dap".to_string()),
                status: DapSessionStatus::Stopped,
                active_thread_id: Some(1),
                stop_reason: Some("breakpoint".to_string()),
                active_frame: Some(DapStackFrame {
                    id: 1,
                    name: "Main".to_string(),
                    file_path: Some("C:/Proj/Main.cs".to_string()),
                    line: 5,
                    column: 1,
                }),
                call_stack: vec![],
                variables: vec![DapVariable {
                    name: "count".to_string(),
                    value: "3".to_string(),
                    var_type: Some("int".to_string()),
                    variables_reference: 0,
                }],
                breakpoints: state.breakpoints,
                last_error: None,
            },
            None,
        );
        assert_eq!(updated.status, DapSessionStatus::Stopped);
        assert_eq!(updated.variables.len(), 1);

        // Clearing breakpoints removes map entry
        let empty = bridge.set_breakpoints("C:/Proj/Main.cs", vec![], None);
        assert!(empty.is_empty());
        assert!(!bridge.get_state().breakpoints.contains_key(&key));
    }

    #[tokio::test]
    async fn test_tcp_dap_session_handshake_stopped_and_step() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let server = tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let (r, mut w) = socket.into_split();
            let mut reader = BufReader::new(r);

            // Receive initialize
            let init = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(init["command"], "initialize");

            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 1,
                    "type": "response",
                    "request_seq": init["seq"],
                    "success": true,
                    "command": "initialize"
                }),
            )
            .await
            .unwrap();

            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 2,
                    "type": "event",
                    "event": "initialized"
                }),
            )
            .await
            .unwrap();

            // Expect setBreakpoints then configurationDone
            let msg_a = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(msg_a["command"], "setBreakpoints");
            let msg_b = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(msg_b["command"], "configurationDone");

            // Emit stopped event
            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 3,
                    "type": "event",
                    "event": "stopped",
                    "body": { "reason": "breakpoint", "threadId": 9 }
                }),
            )
            .await
            .unwrap();

            let stack_req = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(stack_req["command"], "stackTrace");
            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 4,
                    "type": "response",
                    "request_seq": stack_req["seq"],
                    "success": true,
                    "command": "stackTrace",
                    "body": {
                        "stackFrames": [{
                            "id": 1,
                            "name": "_process",
                            "source": { "path": "res://Main.gd" },
                            "line": 12,
                            "column": 1
                        }]
                    }
                }),
            )
            .await
            .unwrap();

            let scopes_req = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(scopes_req["command"], "scopes");
            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 5,
                    "type": "response",
                    "request_seq": scopes_req["seq"],
                    "success": true,
                    "command": "scopes",
                    "body": { "scopes": [{ "name": "Locals", "variablesReference": 42 }] }
                }),
            )
            .await
            .unwrap();

            let vars_req = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(vars_req["command"], "variables");
            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 6,
                    "type": "response",
                    "request_seq": vars_req["seq"],
                    "success": true,
                    "command": "variables",
                    "body": { "variables": [{ "name": "delta", "value": "0.016", "type": "float", "variablesReference": 0 }] }
                }),
            )
            .await
            .unwrap();

            // Wait for step request
            let step_req = read_dap_message(&mut reader).await.unwrap().unwrap();
            assert_eq!(step_req["command"], "next");
            assert_eq!(step_req["arguments"]["threadId"], 9);

            write_dap_message(
                &mut w,
                &serde_json::json!({
                    "seq": 7,
                    "type": "event",
                    "event": "terminated"
                }),
            )
            .await
            .unwrap();
        });

        let bridge = DapBridge::new();
        bridge.set_breakpoints("res://Main.gd", vec![12], None);
        let session = bridge
            .start_session(
                DapSessionConfig {
                    session_id: Some("godot-test".to_string()),
                    name: "Godot DAP".to_string(),
                    adapter: "godot".to_string(),
                    program: None,
                    cwd: None,
                    transport: DapTransport::Tcp {
                        host: "127.0.0.1".to_string(),
                        port,
                    },
                },
                None,
            )
            .unwrap();

        // Wait until stopped state with variables arrives
        for _ in 0..40 {
            let st = bridge.get_state();
            if st.status == DapSessionStatus::Stopped && !st.variables.is_empty() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }

        let st = bridge.get_state();
        assert_eq!(st.status, DapSessionStatus::Stopped);
        assert_eq!(st.active_thread_id, Some(9));
        assert_eq!(st.call_stack.len(), 1);
        assert_eq!(st.variables[0].name, "delta");

        bridge
            .step_action(Some(&session.session_id), DapStepAction::Next, None)
            .unwrap();

        for _ in 0..40 {
            if bridge.get_state().status == DapSessionStatus::Terminated {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }

        assert_eq!(bridge.get_state().status, DapSessionStatus::Terminated);
        server.await.unwrap();
        assert!(bridge.stop_session(&session.session_id, None));
    }
}
