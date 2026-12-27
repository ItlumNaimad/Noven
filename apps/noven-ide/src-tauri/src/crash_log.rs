use std::fs::{self, OpenOptions};
use std::io::Write;
use std::panic;
use std::path::{Path, PathBuf};
use std::sync::Once;
use std::time::{SystemTime, UNIX_EPOCH};

static PANIC_HOOK_ONCE: Once = Once::new();

/// Resolves `<noven_data_dir>/logs/ide-crash.log` via `noven_core::paths::primary_noven_dir()`,
/// falling back to `<temp_dir>/noven-logs/ide-crash.log` if the resolved base path is empty or relative.
pub fn crash_log_path() -> PathBuf {
    let base = noven_core::paths::primary_noven_dir();
    if base.as_os_str().is_empty() || !base.is_absolute() {
        return std::env::temp_dir()
            .join("noven-logs")
            .join("ide-crash.log");
    }
    base.join("logs").join("ide-crash.log")
}

/// Appends a single timestamped entry to `path`, creating parent directories as needed.
/// Never panics and silently swallows all I/O errors.
pub fn append_crash_entry(path: &Path, message: &str) {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }

    let timestamp = chrono::Utc::now().to_rfc3339();
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "[{timestamp}] {message}");
        let _ = file.flush();
    }
}

/// Installs a global panic hook that logs panic details and a captured backtrace to
/// `crash_log_path()` before forwarding to the previously registered hook.
/// Guarded with `std::sync::Once` so repeated calls are safe no-ops.
pub fn install_panic_hook() {
    PANIC_HOOK_ONCE.call_once(|| {
        let prev_hook = panic::take_hook();
        panic::set_hook(Box::new(move |info| {
            let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
                (*s).to_string()
            } else if let Some(s) = info.payload().downcast_ref::<String>() {
                s.clone()
            } else {
                "non-string panic payload".to_string()
            };

            let location = info
                .location()
                .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
                .unwrap_or_else(|| "<unknown>".to_string());

            let thread_name = std::thread::current()
                .name()
                .unwrap_or("<unnamed>")
                .to_string();

            let epoch_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0);

            let backtrace = std::backtrace::Backtrace::capture();
            let entry = format!(
                "PANIC epoch_ms={epoch_ms} thread={thread_name} location={location} message={payload}\nbacktrace:\n{backtrace}"
            );

            append_crash_entry(&crash_log_path(), &entry);
            prev_hook(info);
        }));
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_append_crash_entry_creates_parent_dir_and_preserves_entries() {
        let unique = uuid::Uuid::new_v4();
        let temp_root = std::env::temp_dir().join(format!("noven_ide_crash_log_test_{unique}"));
        let log_file = temp_root.join("nested").join("logs").join("ide-crash.log");

        assert!(!temp_root.exists());

        append_crash_entry(&log_file, "first crash entry");
        append_crash_entry(&log_file, "second crash entry");

        let content = fs::read_to_string(&log_file).expect("crash log file should be readable");
        let lines: Vec<&str> = content.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].starts_with('[') && lines[0].contains("] first crash entry"));
        assert!(lines[1].starts_with('[') && lines[1].contains("] second crash entry"));

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_append_crash_entry_swallows_io_errors() {
        let unique = uuid::Uuid::new_v4();
        let dir_path = std::env::temp_dir().join(format!("noven_ide_crash_log_dir_{unique}"));
        let _ = fs::create_dir_all(&dir_path);

        // Passing an existing directory path fails to open as a file; must not panic.
        append_crash_entry(&dir_path, "should be swallowed");

        let _ = fs::remove_dir_all(&dir_path);
    }

    #[test]
    fn test_crash_log_path_has_expected_suffix() {
        let path = crash_log_path();
        assert!(path.ends_with(Path::new("logs").join("ide-crash.log"))
            || path.ends_with(Path::new("noven-logs").join("ide-crash.log")));
    }
}
