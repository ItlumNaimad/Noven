use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PtyOutputEvent {
    pub session_id: String,
    pub data: String,
}

#[cfg(windows)]
mod win_job {
    use core::ffi::c_void;
    use std::mem::size_of;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, JobObjectExtendedLimitInformation, SetInformationJobObject,
        TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_SET_QUOTA, PROCESS_TERMINATE,
    };

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(
            lp_job_attributes: *const c_void,
            lp_name: *const u16,
        ) -> HANDLE;
    }

    pub struct WindowsJobHandle {
        handle: HANDLE,
    }

    // Kernel Job Object HANDLEs are process-wide and safe to transfer across threads
    // when uniquely owned by this wrapper.
    unsafe impl Send for WindowsJobHandle {}

    impl WindowsJobHandle {
        pub fn create_and_assign(pid: u32) -> Result<Self, String> {
            unsafe {
                let job = CreateJobObjectW(core::ptr::null(), core::ptr::null());
                if job.is_null() || job == INVALID_HANDLE_VALUE {
                    return Err("CreateJobObjectW failed".to_string());
                }

                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = core::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;

                let ok = SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    &info as *const _ as *const c_void,
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if ok == 0 {
                    CloseHandle(job);
                    return Err("SetInformationJobObject failed".to_string());
                }

                let proc_handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
                if proc_handle.is_null() || proc_handle == INVALID_HANDLE_VALUE {
                    CloseHandle(job);
                    return Err("OpenProcess failed".to_string());
                }
                let assigned = AssignProcessToJobObject(job, proc_handle);
                CloseHandle(proc_handle);
                if assigned == 0 {
                    CloseHandle(job);
                    return Err("AssignProcessToJobObject failed".to_string());
                }

                Ok(Self { handle: job })
            }
        }
    }

    impl Drop for WindowsJobHandle {
        fn drop(&mut self) {
            unsafe {
                if !self.handle.is_null() && self.handle != INVALID_HANDLE_VALUE {
                    let _ = TerminateJobObject(self.handle, 1);
                    let _ = CloseHandle(self.handle);
                    self.handle = core::ptr::null_mut();
                }
            }
        }
    }
}

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    #[cfg(windows)]
    job: Option<win_job::WindowsJobHandle>,
    stop_flag: Arc<AtomicBool>,
}

impl PtySession {
    fn terminate(&mut self) {
        if self.stop_flag.swap(true, Ordering::AcqRel) {
            return;
        }
        // Swallow benign termination errors (e.g., process already exited / access denied).
        let _ = self.child.kill();
        #[cfg(windows)]
        {
            // Dropping the WindowsJobHandle terminates the entire process tree
            // and closes the underlying kernel HANDLE cleanly.
            self.job.take();
        }
    }
}

impl Drop for PtySession {
    fn drop(&mut self) {
        self.terminate();
    }
}

pub struct PtyManager {
    sessions: Mutex<HashMap<String, PtySession>>,
}

impl Default for PtyManager {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for PtyManager {
    fn drop(&mut self) {
        self.kill_all();
    }
}

impl PtyManager {
    pub fn new() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
        }
    }

    pub fn spawn_session(
        &self,
        cwd: Option<String>,
        cols: u16,
        rows: u16,
        on_output: Channel<PtyOutputEvent>,
    ) -> Result<String, String> {
        let session_id = Uuid::new_v4().to_string();

        // If a session with this ID already exists, remove it under lock and
        // terminate/drop it outside the lock before spawning the replacement.
        let existing = {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "PTY session map mutex poisoned".to_string())?;
            guard.remove(&session_id)
        };
        if let Some(mut old) = existing {
            old.terminate();
            drop(old);
        }

        let pty_system = native_pty_system();
        let size = PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        };

        let pair = pty_system
            .openpty(size)
            .map_err(|e| format!("Failed to open PTY: {e}"))?;

        let resolved_cwd = cwd.as_deref().and_then(|raw| {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else {
                let p = Path::new(trimmed);
                if p.is_dir() {
                    Some(p.to_path_buf())
                } else {
                    None
                }
            }
        });

        let shells = candidate_shells();
        let mut child: Option<Box<dyn Child + Send + Sync>> = None;
        let mut last_err = String::from("No shell candidate succeeded");

        for shell in shells {
            let mut cmd = CommandBuilder::new(&shell);
            if let Some(ref dir) = resolved_cwd {
                cmd.cwd(dir);
            }
            cmd.env("TERM", "xterm-256color");
            cmd.env("COLORTERM", "truecolor");

            match pair.slave.spawn_command(cmd) {
                Ok(c) => {
                    child = Some(c);
                    break;
                }
                Err(e) => {
                    last_err = format!("Failed to spawn '{shell}': {e}");
                }
            }
        }

        let child = child.ok_or(last_err)?;

        #[cfg(windows)]
        let job = child
            .process_id()
            .and_then(|pid| win_job::WindowsJobHandle::create_and_assign(pid).ok());

        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to acquire PTY writer: {e}"))?;
        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;

        let stop_flag = Arc::new(AtomicBool::new(false));

        let reader_stop = Arc::clone(&stop_flag);
        let coalescer_stop = Arc::clone(&stop_flag);
        let coalescer_sid = session_id.clone();

        let (chunk_tx, chunk_rx) = mpsc::channel::<Vec<u8>>();

        std::thread::Builder::new()
            .name(format!("pty-read-{}", &session_id[..8]))
            .spawn(move || {
                let mut buf = [0u8; 4096];
                while !reader_stop.load(Ordering::Acquire) {
                    match reader.read(&mut buf) {
                        Ok(0) => break,
                        Ok(n) => {
                            if chunk_tx.send(buf[..n].to_vec()).is_err() {
                                break;
                            }
                        }
                        Err(e) => {
                            if e.kind() == std::io::ErrorKind::Interrupted {
                                continue;
                            }
                            break;
                        }
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn PTY reader thread: {e}"))?;

        std::thread::Builder::new()
            .name(format!("pty-flush-{}", &session_id[..8]))
            .spawn(move || {
                const COALESCE_WINDOW: Duration = Duration::from_millis(16);
                const IMMEDIATE_FLUSH_BYTES: usize = 4096;

                let mut pending: Vec<u8> = Vec::with_capacity(IMMEDIATE_FLUSH_BYTES);
                let mut utf8_carry: Vec<u8> = Vec::new();

                while !coalescer_stop.load(Ordering::Acquire) {
                    match chunk_rx.recv() {
                        Ok(first) => {
                            pending.extend_from_slice(&first);
                            let batch_start = Instant::now();

                            while pending.len() < IMMEDIATE_FLUSH_BYTES
                                && !coalescer_stop.load(Ordering::Acquire)
                            {
                                let elapsed = batch_start.elapsed();
                                if elapsed >= COALESCE_WINDOW {
                                    break;
                                }
                                match chunk_rx.recv_timeout(COALESCE_WINDOW - elapsed) {
                                    Ok(more) => pending.extend_from_slice(&more),
                                    Err(mpsc::RecvTimeoutError::Timeout) => break,
                                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                                }
                            }

                            let text = decode_utf8_streaming(&mut utf8_carry, &pending, false);
                            pending.clear();
                            if !text.is_empty()
                                && on_output
                                    .send(PtyOutputEvent {
                                        session_id: coalescer_sid.clone(),
                                        data: text,
                                    })
                                    .is_err()
                            {
                                break;
                            }
                        }
                        Err(_) => break,
                    }
                }

                if !utf8_carry.is_empty() {
                    let tail = decode_utf8_streaming(&mut utf8_carry, &[], true);
                    if !tail.is_empty() {
                        let _ = on_output.send(PtyOutputEvent {
                            session_id: coalescer_sid,
                            data: tail,
                        });
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn PTY coalescer thread: {e}"))?;

        let session = PtySession {
            master: pair.master,
            writer,
            child,
            #[cfg(windows)]
            job,
            stop_flag,
        };

        let displaced = {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "PTY session map mutex poisoned".to_string())?;
            guard.insert(session_id.clone(), session)
        };
        if let Some(mut old) = displaced {
            old.terminate();
            drop(old);
        }

        Ok(session_id)
    }

    pub fn write_session(&self, session_id: &str, data: &str) -> Result<(), String> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| "PTY session map mutex poisoned".to_string())?;
        let session = guard
            .get_mut(session_id)
            .ok_or_else(|| format!("PTY session '{session_id}' not found"))?;
        session
            .writer
            .write_all(data.as_bytes())
            .map_err(|e| format!("Failed to write to PTY '{session_id}': {e}"))?;
        session
            .writer
            .flush()
            .map_err(|e| format!("Failed to flush PTY '{session_id}': {e}"))?;
        Ok(())
    }

    pub fn resize_session(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| "PTY session map mutex poisoned".to_string())?;
        let session = guard
            .get(session_id)
            .ok_or_else(|| format!("PTY session '{session_id}' not found"))?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to resize PTY '{session_id}': {e}"))?;
        Ok(())
    }

    pub fn kill_session(&self, session_id: &str) -> Result<(), String> {
        let removed = {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "PTY session map mutex poisoned".to_string())?;
            guard.remove(session_id)
        };
        let mut session =
            removed.ok_or_else(|| format!("PTY session '{session_id}' not found"))?;
        session.terminate();
        drop(session);
        Ok(())
    }

    pub fn kill_all(&self) {
        let drained: Vec<PtySession> = match self.sessions.lock() {
            Ok(mut guard) => guard.drain().map(|(_, s)| s).collect(),
            Err(poisoned) => poisoned.into_inner().drain().map(|(_, s)| s).collect(),
        };
        for mut session in drained {
            session.terminate();
            drop(session);
        }
    }
}

fn candidate_shells() -> Vec<String> {
    #[cfg(windows)]
    {
        vec![
            "pwsh.exe".to_string(),
            "powershell.exe".to_string(),
            "cmd.exe".to_string(),
        ]
    }
    #[cfg(not(windows))]
    {
        let mut list = Vec::new();
        if let Ok(shell) = std::env::var("SHELL") {
            let trimmed = shell.trim();
            if !trimmed.is_empty() {
                list.push(trimmed.to_string());
            }
        }
        if !list.iter().any(|s| s == "/bin/bash") {
            list.push("/bin/bash".to_string());
        }
        if !list.iter().any(|s| s == "/bin/sh") {
            list.push("/bin/sh".to_string());
        }
        list
    }
}

/// Decodes `incoming` appended to `carry` using lossy UTF-8 decoding while
/// preserving incomplete trailing multi-byte sequences across chunk boundaries
/// unless `eof` is true.
fn decode_utf8_streaming(carry: &mut Vec<u8>, incoming: &[u8], eof: bool) -> String {
    let mut combined = Vec::with_capacity(carry.len() + incoming.len());
    combined.extend_from_slice(carry);
    combined.extend_from_slice(incoming);
    carry.clear();

    if combined.is_empty() {
        return String::new();
    }

    let mut out = String::new();
    let mut offset = 0usize;

    while offset < combined.len() {
        match std::str::from_utf8(&combined[offset..]) {
            Ok(valid) => {
                out.push_str(valid);
                break;
            }
            Err(err) => {
                let valid_len = err.valid_up_to();
                if valid_len > 0 {
                    // Safety: validated by std::str::from_utf8 above.
                    if let Ok(prefix) = std::str::from_utf8(&combined[offset..offset + valid_len]) {
                        out.push_str(prefix);
                    }
                    offset += valid_len;
                }

                match err.error_len() {
                    Some(invalid_len) => {
                        out.push('\u{FFFD}');
                        offset += invalid_len;
                    }
                    None => {
                        if eof {
                            out.push('\u{FFFD}');
                            break;
                        } else {
                            carry.extend_from_slice(&combined[offset..]);
                            break;
                        }
                    }
                }
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::InvokeResponseBody;

    #[test]
    fn test_decode_utf8_streaming_preserves_split_multibyte_chars() {
        let mut carry = Vec::new();
        // Polish 'ł' is [0xC5, 0x82], emoji '🚀' is [0xF0, 0x9F, 0x9A, 0x80]
        let full = "Zażółć 🚀".as_bytes();
        let split_point = full.len() - 2; // inside 4-byte emoji sequence

        let part1 = decode_utf8_streaming(&mut carry, &full[..split_point], false);
        assert!(!carry.is_empty());

        let part2 = decode_utf8_streaming(&mut carry, &full[split_point..], false);
        assert!(carry.is_empty());
        assert_eq!(format!("{part1}{part2}"), "Zażółć 🚀");
    }

    #[test]
    fn test_decode_utf8_streaming_flushes_incomplete_on_eof() {
        let mut carry = Vec::new();
        let partial = &[b'a', 0xF0, 0x9F];
        let p1 = decode_utf8_streaming(&mut carry, partial, false);
        assert_eq!(p1, "a");
        assert_eq!(carry, vec![0xF0, 0x9F]);

        let p2 = decode_utf8_streaming(&mut carry, &[], true);
        assert_eq!(p2, "\u{FFFD}");
        assert!(carry.is_empty());
    }

    #[test]
    fn test_pty_manager_spawn_write_resize_kill_lifecycle() {
        let manager = PtyManager::new();
        let collected = Arc::new(Mutex::new(String::new()));
        let collected_cb = Arc::clone(&collected);

        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                if let Ok(evt) = serde_json::from_str::<PtyOutputEvent>(&json) {
                    if let Ok(mut buf) = collected_cb.lock() {
                        buf.push_str(&evt.data);
                    }
                }
            }
            Ok(())
        });

        let cwd = std::env::current_dir()
            .ok()
            .map(|p| p.to_string_lossy().into_owned());
        let session_id = manager
            .spawn_session(cwd, 80, 24, channel)
            .expect("spawn_session should succeed");

        manager
            .resize_session(&session_id, 100, 30)
            .expect("resize_session should succeed");

        #[cfg(windows)]
        let echo_cmd = "echo NOVEN_PTY_TEST_MARKER\r\n";
        #[cfg(not(windows))]
        let echo_cmd = "echo NOVEN_PTY_TEST_MARKER\n";

        let mut dsr_replied = false;
        let mut cmd_sent = false;
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut found = false;
        while Instant::now() < deadline {
            let snapshot = collected.lock().ok().map(|s| s.clone()).unwrap_or_default();
            if snapshot.contains("NOVEN_PTY_TEST_MARKER") {
                found = true;
                break;
            }
            if !dsr_replied && snapshot.contains("\x1b[6n") {
                // Simulate terminal CPR response to ConPTY/PSReadLine DSR query.
                let _ = manager.write_session(&session_id, "\x1b[1;1R");
                dsr_replied = true;
            }
            if !cmd_sent && (dsr_replied || snapshot.len() > 2) {
                manager
                    .write_session(&session_id, echo_cmd)
                    .expect("write_session should succeed");
                cmd_sent = true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        if !cmd_sent {
            manager
                .write_session(&session_id, echo_cmd)
                .expect("write_session should succeed");
        }

        assert!(
            found,
            "Expected PTY output to contain NOVEN_PTY_TEST_MARKER, got: {:?}",
            collected.lock().ok().map(|s| s.clone())
        );

        manager
            .kill_session(&session_id)
            .expect("kill_session should succeed");

        // Writing or killing a terminated session must fail cleanly.
        assert!(manager.write_session(&session_id, "echo nope\n").is_err());
        assert!(manager.kill_session(&session_id).is_err());
    }

    #[test]
    fn test_pty_manager_concurrent_and_repeated_kill_never_deadlocks() {
        let manager = Arc::new(PtyManager::new());

        // Repeated/concurrent kills on a missing session ID.
        for _ in 0..3 {
            assert!(manager.kill_session("missing-session-id").is_err());
        }

        let channel = Channel::new(|_body| Ok(()));
        let session_id = manager
            .spawn_session(None, 80, 24, channel)
            .expect("spawn_session should succeed");

        const THREADS: usize = 6;
        let barrier = Arc::new(std::sync::Barrier::new(THREADS));
        let handles: Vec<_> = (0..THREADS)
            .map(|_| {
                let mgr = Arc::clone(&manager);
                let sid = session_id.clone();
                let b = Arc::clone(&barrier);
                std::thread::spawn(move || {
                    b.wait();
                    mgr.kill_session(&sid).is_ok()
                })
            })
            .collect();

        let ok_count = handles
            .into_iter()
            .filter_map(|h| h.join().expect("kill thread should not panic").then_some(()))
            .count();
        assert_eq!(ok_count, 1, "exactly one concurrent kill_session should succeed");

        // Repeated kill_all calls must be safe no-ops.
        manager.kill_all();
        manager.kill_all();
    }
}
