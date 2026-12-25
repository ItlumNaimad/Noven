use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Component, Path};
use std::sync::Mutex;
use tauri::State;

const MAX_AUDIT_ENTRIES_PER_EXTENSION: usize = 200;

/// Capability permissions that a `.nvpkg` WASM extension may request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExtensionPermission {
    FsRead,
    FsWrite,
    Network,
    Commands,
}

impl ExtensionPermission {
    pub const ALL: [ExtensionPermission; 4] = [
        ExtensionPermission::FsRead,
        ExtensionPermission::FsWrite,
        ExtensionPermission::Network,
        ExtensionPermission::Commands,
    ];

    pub fn as_str(&self) -> &'static str {
        match self {
            ExtensionPermission::FsRead => "fs_read",
            ExtensionPermission::FsWrite => "fs_write",
            ExtensionPermission::Network => "network",
            ExtensionPermission::Commands => "commands",
        }
    }

    /// High-risk capabilities surface explicit warnings in the IDE UI.
    pub fn is_high_risk(&self) -> bool {
        matches!(
            self,
            ExtensionPermission::FsWrite | ExtensionPermission::Network
        )
    }
}

/// Manifest schema for `.nvpkg` WASM extensions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExtensionManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub entry_wasm: String,
    #[serde(default)]
    pub permissions: Vec<ExtensionPermission>,
    #[serde(default)]
    pub description: String,
}

/// Audit event recorded on permission grant, revoke, allow, or deny.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PermissionAuditEvent {
    pub timestamp: String,
    pub extension_id: String,
    pub permission: ExtensionPermission,
    /// One of: "grant" | "revoke" | "check_allow" | "check_deny"
    pub action: String,
    pub allowed: bool,
    pub reason: String,
}

/// Structured decision returned by the capability enforcement guard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PermissionCheckResult {
    pub extension_id: String,
    pub permission: ExtensionPermission,
    pub allowed: bool,
    pub reason: String,
    pub recorded_at: String,
}

/// Installed extension state tracked by the sandbox.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledExtension {
    pub manifest: ExtensionManifest,
    pub granted_permissions: BTreeMap<ExtensionPermission, bool>,
    pub audit_trail: Vec<PermissionAuditEvent>,
    pub enabled: bool,
}

/// Strict validator for relative asset paths inside a `.nvpkg` archive.
///
/// Rejects null bytes, drive prefixes, colons, absolute/UNC paths, any `..`
/// traversal segment (POSIX `/` or Windows `\`), empty paths, and empty
/// internal segments. Returns the normalized forward-slash relative path.
pub fn validate_relative_asset_path(raw: &str) -> Result<String, String> {
    if raw.is_empty() || raw.trim().is_empty() {
        return Err("Asset path must not be empty".to_string());
    }
    if raw.contains('\0') {
        return Err("Asset path must not contain null bytes".to_string());
    }
    if raw != raw.trim() {
        return Err("Asset path must not have leading or trailing whitespace".to_string());
    }

    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!("Drive prefix is not allowed in asset path: {raw}"));
    }
    if raw.contains(':') {
        return Err(format!("Colons are not allowed in asset path: {raw}"));
    }
    if raw.starts_with('/') || raw.starts_with('\\') {
        return Err(format!("Absolute or UNC asset paths are not allowed: {raw}"));
    }

    let unified = raw.replace('\\', "/");
    if unified.starts_with('/') {
        return Err(format!("Absolute asset paths are not allowed: {raw}"));
    }

    let mut clean_segments: Vec<&str> = Vec::new();
    for segment in unified.split('/') {
        if segment.is_empty() {
            return Err(format!("Empty path segment is not allowed in asset path: {raw}"));
        }
        if segment == ".." {
            return Err(format!(
                "Path traversal ('..') is not allowed in asset path: {raw}"
            ));
        }
        if segment == "." {
            continue;
        }
        clean_segments.push(segment);
    }

    if clean_segments.is_empty() {
        return Err(format!("Asset path does not resolve to a file: {raw}"));
    }

    let normalized = clean_segments.join("/");

    // Defense-in-depth check using std::path::Path components.
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Prefix(_) | Component::RootDir | Component::ParentDir => {
                return Err(format!("Forbidden path component in asset path: {raw}"));
            }
            Component::CurDir | Component::Normal(_) => {}
        }
    }

    Ok(normalized)
}

fn validate_extension_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err("Extension id must not be empty".to_string());
    }
    if trimmed.contains("..") {
        return Err("Extension id must not contain '..'".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(format!(
            "Extension id '{trimmed}' may only contain ASCII alphanumeric, '-', '_', or '.'"
        ));
    }
    Ok(trimmed.to_string())
}

/// Validates and normalizes an [`ExtensionManifest`].
pub fn validate_manifest(manifest: &ExtensionManifest) -> Result<ExtensionManifest, String> {
    let id = validate_extension_id(&manifest.id)?;
    let name = manifest.name.trim().to_string();
    if name.is_empty() {
        return Err("Extension name must not be empty".to_string());
    }
    let version = manifest.version.trim().to_string();
    if version.is_empty() {
        return Err("Extension version must not be empty".to_string());
    }

    let entry_wasm = validate_relative_asset_path(&manifest.entry_wasm)?;
    let lower_entry = entry_wasm.to_ascii_lowercase();
    if !lower_entry.ends_with(".wasm") {
        return Err(format!(
            "Extension entry_wasm must end with '.wasm', got: {}",
            manifest.entry_wasm
        ));
    }
    let file_name = entry_wasm.rsplit('/').next().unwrap_or(&entry_wasm);
    if file_name.len() <= ".wasm".len() {
        return Err(format!(
            "Extension entry_wasm must specify a filename before '.wasm', got: {}",
            manifest.entry_wasm
        ));
    }

    let mut permissions = Vec::new();
    for perm in &manifest.permissions {
        if !permissions.contains(perm) {
            permissions.push(*perm);
        }
    }

    Ok(ExtensionManifest {
        id,
        name,
        version,
        entry_wasm,
        permissions,
        description: manifest.description.trim().to_string(),
    })
}

/// Parses and validates a `.nvpkg` manifest JSON document.
pub fn parse_manifest_json(raw: &str) -> Result<ExtensionManifest, String> {
    let parsed: ExtensionManifest =
        serde_json::from_str(raw).map_err(|e| format!("Invalid extension manifest JSON: {e}"))?;
    validate_manifest(&parsed)
}

fn push_audit(ext: &mut InstalledExtension, event: PermissionAuditEvent) {
    ext.audit_trail.push(event);
    if ext.audit_trail.len() > MAX_AUDIT_ENTRIES_PER_EXTENSION {
        let excess = ext.audit_trail.len() - MAX_AUDIT_ENTRIES_PER_EXTENSION;
        ext.audit_trail.drain(0..excess);
    }
}

/// Managed Tauri state holding registered extensions and their capability state.
#[derive(Debug, Default)]
pub struct ExtensionSandboxState {
    extensions: Mutex<BTreeMap<String, InstalledExtension>>,
}

impl ExtensionSandboxState {
    pub fn new() -> Self {
        Self {
            extensions: Mutex::new(BTreeMap::new()),
        }
    }

    /// Validates and registers a manifest. All requested permissions default to
    /// denied (`false`) until explicitly granted by the user.
    pub fn register_manifest(
        &self,
        manifest: ExtensionManifest,
    ) -> Result<InstalledExtension, String> {
        let validated = validate_manifest(&manifest)?;
        let mut granted_permissions = BTreeMap::new();
        for perm in ExtensionPermission::ALL {
            granted_permissions.insert(perm, false);
        }

        let installed = InstalledExtension {
            manifest: validated,
            granted_permissions,
            audit_trail: Vec::new(),
            enabled: true,
        };

        let mut map = self
            .extensions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.insert(installed.manifest.id.clone(), installed.clone());
        Ok(installed)
    }

    pub fn list_extensions(&self) -> Vec<InstalledExtension> {
        let map = self
            .extensions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        map.values().cloned().collect()
    }

    /// Grants or revokes a declared permission and records an audit event.
    pub fn set_permission(
        &self,
        extension_id: &str,
        permission: ExtensionPermission,
        granted: bool,
    ) -> Result<InstalledExtension, String> {
        let mut map = self
            .extensions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let ext = map
            .get_mut(extension_id)
            .ok_or_else(|| format!("Extension '{extension_id}' is not registered"))?;

        if granted && !ext.manifest.permissions.contains(&permission) {
            let reason = format!(
                "Cannot grant undeclared permission '{}' to extension '{extension_id}'",
                permission.as_str()
            );
            push_audit(
                ext,
                PermissionAuditEvent {
                    timestamp: Utc::now().to_rfc3339(),
                    extension_id: extension_id.to_string(),
                    permission,
                    action: "check_deny".to_string(),
                    allowed: false,
                    reason: reason.clone(),
                },
            );
            return Err(reason);
        }

        ext.granted_permissions.insert(permission, granted);
        let action = if granted { "grant" } else { "revoke" };
        let reason = if granted {
            format!(
                "Permission '{}' granted by user for '{extension_id}'",
                permission.as_str()
            )
        } else {
            format!(
                "Permission '{}' revoked by user for '{extension_id}'",
                permission.as_str()
            )
        };
        push_audit(
            ext,
            PermissionAuditEvent {
                timestamp: Utc::now().to_rfc3339(),
                extension_id: extension_id.to_string(),
                permission,
                action: action.to_string(),
                allowed: granted,
                reason,
            },
        );

        Ok(ext.clone())
    }

    pub fn set_enabled(&self, extension_id: &str, enabled: bool) -> Result<InstalledExtension, String> {
        let mut map = self
            .extensions
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let ext = map
            .get_mut(extension_id)
            .ok_or_else(|| format!("Extension '{extension_id}' is not registered"))?;
        ext.enabled = enabled;
        Ok(ext.clone())
    }

    /// Capability enforcement guard. Returns a structured allow/deny decision
    /// with a human-readable reason and appends an audit record when the
    /// extension exists.
    pub fn check_permission_impl(
        &self,
        extension_id: &str,
        permission: ExtensionPermission,
        context: Option<&str>,
    ) -> PermissionCheckResult {
        let now = Utc::now().to_rfc3339();
        let mut map = self
            .extensions
            .lock()
            .unwrap_or_else(|e| e.into_inner());

        let Some(ext) = map.get_mut(extension_id) else {
            return PermissionCheckResult {
                extension_id: extension_id.to_string(),
                permission,
                allowed: false,
                reason: format!("Extension '{extension_id}' is not registered"),
                recorded_at: now,
            };
        };

        let ctx_suffix = context
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!(" (context: {s})"))
            .unwrap_or_default();

        let (allowed, reason) = if !ext.enabled {
            (
                false,
                format!("Extension '{extension_id}' is disabled{ctx_suffix}"),
            )
        } else if !ext.manifest.permissions.contains(&permission) {
            (
                false,
                format!(
                    "Permission '{}' is not declared in manifest for '{extension_id}'{ctx_suffix}",
                    permission.as_str()
                ),
            )
        } else if ext.granted_permissions.get(&permission).copied().unwrap_or(false) {
            (
                true,
                format!(
                    "Permission '{}' allowed for '{extension_id}'{ctx_suffix}",
                    permission.as_str()
                ),
            )
        } else {
            (
                false,
                format!(
                    "Permission '{}' is denied or revoked for '{extension_id}'{ctx_suffix}",
                    permission.as_str()
                ),
            )
        };

        push_audit(
            ext,
            PermissionAuditEvent {
                timestamp: now.clone(),
                extension_id: extension_id.to_string(),
                permission,
                action: if allowed {
                    "check_allow".to_string()
                } else {
                    "check_deny".to_string()
                },
                allowed,
                reason: reason.clone(),
            },
        );

        PermissionCheckResult {
            extension_id: extension_id.to_string(),
            permission,
            allowed,
            reason,
            recorded_at: now,
        }
    }
}

#[tauri::command]
pub fn ext_register_manifest(
    manifest: ExtensionManifest,
    state: State<'_, ExtensionSandboxState>,
) -> Result<InstalledExtension, String> {
    state.register_manifest(manifest)
}

#[tauri::command]
pub fn ext_list_extensions(state: State<'_, ExtensionSandboxState>) -> Vec<InstalledExtension> {
    state.list_extensions()
}

#[tauri::command]
pub fn ext_set_permission(
    extension_id: String,
    permission: ExtensionPermission,
    granted: bool,
    state: State<'_, ExtensionSandboxState>,
) -> Result<InstalledExtension, String> {
    state.set_permission(&extension_id, permission, granted)
}

#[tauri::command]
pub fn ext_check_permission(
    extension_id: String,
    permission: ExtensionPermission,
    context: Option<String>,
    state: State<'_, ExtensionSandboxState>,
) -> PermissionCheckResult {
    state.check_permission_impl(&extension_id, permission, context.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_manifest() -> ExtensionManifest {
        ExtensionManifest {
            id: "noven.theme-helper".to_string(),
            name: "Theme Helper".to_string(),
            version: "0.1.0".to_string(),
            entry_wasm: "dist/plugin.wasm".to_string(),
            permissions: vec![
                ExtensionPermission::FsRead,
                ExtensionPermission::FsWrite,
                ExtensionPermission::Commands,
            ],
            description: "Inspects and updates theme tokens.".to_string(),
        }
    }

    #[test]
    fn test_parse_manifest_json_valid() {
        let raw = r#"{
            "id": "acme.formatter",
            "name": "ACME Formatter",
            "version": "1.2.3",
            "entry_wasm": "bin\\formatter.wasm",
            "permissions": ["fs_read", "fs_read", "commands"],
            "description": "Formats NVT files."
        }"#;
        let parsed = parse_manifest_json(raw).expect("valid manifest should parse");
        assert_eq!(parsed.id, "acme.formatter");
        assert_eq!(parsed.entry_wasm, "bin/formatter.wasm");
        assert_eq!(
            parsed.permissions,
            vec![ExtensionPermission::FsRead, ExtensionPermission::Commands]
        );
    }

    #[test]
    fn test_parse_manifest_json_rejects_invalid_and_missing_fields() {
        assert!(parse_manifest_json("{not json").is_err());
        assert!(parse_manifest_json(r#"{"id":"x","name":"X","version":"1"}"#).is_err());
        let empty_name = r#"{
            "id": "x.y",
            "name": "   ",
            "version": "1.0.0",
            "entry_wasm": "main.wasm"
        }"#;
        assert!(parse_manifest_json(empty_name).is_err());
    }

    #[test]
    fn test_validate_entry_wasm_extension() {
        let mut m = sample_manifest();
        m.entry_wasm = "dist/plugin.js".to_string();
        assert!(validate_manifest(&m).is_err());

        m.entry_wasm = "dist/plugin.wasm.txt".to_string();
        assert!(validate_manifest(&m).is_err());

        m.entry_wasm = "dist/.wasm".to_string();
        assert!(validate_manifest(&m).is_err());

        m.entry_wasm = "dist/Plugin.WASM".to_string();
        assert!(validate_manifest(&m).is_ok());

        m.entry_wasm = "plugin.wasm".to_string();
        assert_eq!(validate_manifest(&m).unwrap().entry_wasm, "plugin.wasm");
    }

    #[test]
    fn test_validate_relative_asset_path_traversal_edge_cases() {
        let valid_cases = [
            ("plugin.wasm", "plugin.wasm"),
            ("dist/main.wasm", "dist/main.wasm"),
            ("assets\\sub\\main.wasm", "assets/sub/main.wasm"),
            ("./dist/main.wasm", "dist/main.wasm"),
            ("pkg/..wasm", "pkg/..wasm"),
        ];
        for (input, expected) in valid_cases {
            assert_eq!(
                validate_relative_asset_path(input).unwrap(),
                expected,
                "expected valid path for {input:?}"
            );
        }

        let invalid_cases = [
            "",
            "   ",
            ".",
            "./",
            "../plugin.wasm",
            "dist/../../plugin.wasm",
            "dist\\..\\plugin.wasm",
            "a\\..\\..\\b.wasm",
            "dist/..",
            "/etc/passwd",
            "/plugin.wasm",
            "\\Windows\\System32\\plugin.wasm",
            "\\\\server\\share\\plugin.wasm",
            "C:\\evil\\plugin.wasm",
            "c:/evil/plugin.wasm",
            "D:plugin.wasm",
            "dist/plugin.wasm:stream",
            "dist/plugin\0.wasm",
            "dist//plugin.wasm",
            "dist/plugin.wasm/",
            " dist/plugin.wasm",
        ];
        for input in invalid_cases {
            assert!(
                validate_relative_asset_path(input).is_err(),
                "expected rejection for {input:?}"
            );
        }
    }

    #[test]
    fn test_register_defaults_deny_and_grant_revoke_toggling() {
        let state = ExtensionSandboxState::new();
        let installed = state.register_manifest(sample_manifest()).unwrap();
        assert!(installed.enabled);
        assert!(installed.audit_trail.is_empty());
        for perm in ExtensionPermission::ALL {
            assert_eq!(installed.granted_permissions.get(&perm), Some(&false));
        }

        // Grant declared permission
        let after_grant = state
            .set_permission("noven.theme-helper", ExtensionPermission::FsRead, true)
            .unwrap();
        assert_eq!(
            after_grant.granted_permissions.get(&ExtensionPermission::FsRead),
            Some(&true)
        );
        assert_eq!(after_grant.audit_trail.len(), 1);
        assert_eq!(after_grant.audit_trail[0].action, "grant");
        assert!(after_grant.audit_trail[0].allowed);

        // Revoke permission
        let after_revoke = state
            .set_permission("noven.theme-helper", ExtensionPermission::FsRead, false)
            .unwrap();
        assert_eq!(
            after_revoke.granted_permissions.get(&ExtensionPermission::FsRead),
            Some(&false)
        );
        assert_eq!(after_revoke.audit_trail.len(), 2);
        assert_eq!(after_revoke.audit_trail[1].action, "revoke");
        assert!(!after_revoke.audit_trail[1].allowed);

        // Cannot grant undeclared permission (Network is not in sample_manifest)
        let err = state.set_permission("noven.theme-helper", ExtensionPermission::Network, true);
        assert!(err.is_err());

        let list = state.list_extensions();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].audit_trail.len(), 3);
        assert_eq!(list[0].audit_trail[2].action, "check_deny");
    }

    #[test]
    fn test_check_permission_enforcement_paths_and_audit() {
        let state = ExtensionSandboxState::new();

        // Unregistered extension
        let missing = state.check_permission_impl("unknown.ext", ExtensionPermission::FsRead, None);
        assert!(!missing.allowed);
        assert!(missing.reason.contains("not registered"));

        state.register_manifest(sample_manifest()).unwrap();

        // Declared but not yet granted -> denied
        let denied = state.check_permission_impl(
            "noven.theme-helper",
            ExtensionPermission::FsWrite,
            Some("write config.json"),
        );
        assert!(!denied.allowed);
        assert!(denied.reason.contains("denied or revoked"));
        assert!(denied.reason.contains("write config.json"));

        // Undeclared permission -> denied
        let undeclared = state.check_permission_impl(
            "noven.theme-helper",
            ExtensionPermission::Network,
            Some("https://example.com"),
        );
        assert!(!undeclared.allowed);
        assert!(undeclared.reason.contains("not declared"));

        // Granted declared permission -> allowed
        state
            .set_permission("noven.theme-helper", ExtensionPermission::FsWrite, true)
            .unwrap();
        let allowed = state.check_permission_impl(
            "noven.theme-helper",
            ExtensionPermission::FsWrite,
            Some("write theme.json"),
        );
        assert!(allowed.allowed);
        assert!(allowed.reason.contains("allowed"));

        // Disabled extension -> denied even if granted
        state.set_enabled("noven.theme-helper", false).unwrap();
        let disabled = state.check_permission_impl(
            "noven.theme-helper",
            ExtensionPermission::FsWrite,
            None,
        );
        assert!(!disabled.allowed);
        assert!(disabled.reason.contains("disabled"));

        // Audit trail captured: deny(FsWrite), deny(Network), grant(FsWrite), allow(FsWrite), deny(disabled)
        let ext = state.list_extensions().pop().unwrap();
        assert_eq!(ext.audit_trail.len(), 5);
        assert_eq!(
            ext.audit_trail
                .iter()
                .map(|e| e.action.as_str())
                .collect::<Vec<_>>(),
            vec!["check_deny", "check_deny", "grant", "check_allow", "check_deny"]
        );
    }

    #[test]
    fn test_high_risk_permission_flags() {
        assert!(!ExtensionPermission::FsRead.is_high_risk());
        assert!(ExtensionPermission::FsWrite.is_high_risk());
        assert!(ExtensionPermission::Network.is_high_risk());
        assert!(!ExtensionPermission::Commands.is_high_risk());
    }
}
