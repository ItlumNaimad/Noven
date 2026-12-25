use crate::models::{NvPkgManifest, PackageKind, PackageTrustStatus, PublishRequest};
use crate::MarketplaceError;
use std::collections::HashSet;

const EXACT_KNOWN_PERMISSIONS: &[&str] = &[
    "theme:apply",
    "editor:read",
    "editor:write",
    "workspace:read",
    "workspace:write",
    "fs:read",
    "fs:write",
    "nvt:read",
    "nvt:write",
    "net:localhost",
    "terminal:exec",
    "snippets:register",
    "ui:panel",
    "ui:statusbar",
    "wasm:memory",
    "wasm:clock",
    "wasm:random",
];

const DISALLOWED_EXTENSIONS: &[&str] = &[
    "js", "mjs", "cjs", "jsx", "ts", "tsx", "sh", "bash", "zsh", "ps1", "psm1", "bat", "cmd",
    "exe", "dll", "so", "dylib", "msi", "scr", "vbs", "vbe", "com", "pif", "jar", "war", "class",
    "py", "rb", "pl", "php", "app", "dmg", "bin", "elf", "hta", "reg",
];

pub fn is_valid_package_id(id: &str) -> bool {
    let trimmed = id.trim();
    if trimmed.len() < 3 || trimmed.len() > 64 || trimmed.contains("..") {
        return false;
    }
    let mut chars = trimmed.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() {
        return false;
    }
    trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

pub fn is_valid_semver(version: &str) -> bool {
    let core = version.split(['-', '+']).next().unwrap_or_default();
    let parts: Vec<&str> = core.split('.').collect();
    if parts.len() != 3 {
        return false;
    }
    parts
        .iter()
        .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}

pub fn contains_path_traversal_or_absolute(raw_path: &str) -> bool {
    let p = raw_path.trim();
    if p.is_empty() || p.contains('\0') || p.chars().any(char::is_control) {
        return true;
    }
    if p.starts_with('/') || p.starts_with('\\') {
        return true;
    }
    let bytes = p.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return true;
    }
    p.split(['/', '\\']).any(|seg| seg == "..")
}

pub fn has_disallowed_entrypoint_extension(raw_path: &str) -> Option<String> {
    let p = raw_path.trim();
    let file_name = p.rsplit(['/', '\\']).next().unwrap_or(p);
    let (_, ext) = file_name.rsplit_once('.')?;
    let lower_ext = ext.to_ascii_lowercase();
    if DISALLOWED_EXTENSIONS.contains(&lower_ext.as_str()) {
        Some(lower_ext)
    } else {
        None
    }
}

pub fn is_known_permission(perm: &str) -> bool {
    let p = perm.trim();
    if p.is_empty() || p.contains("..") {
        return false;
    }
    if EXACT_KNOWN_PERMISSIONS.contains(&p) {
        return true;
    }
    if let Some(binary) = p
        .strip_prefix("lsp:stdio:")
        .or_else(|| p.strip_prefix("dap:stdio:"))
    {
        return !binary.is_empty()
            && binary.len() <= 64
            && binary
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'));
    }
    if let Some(port_str) = p
        .strip_prefix("lsp:tcp:127.0.0.1:")
        .or_else(|| p.strip_prefix("dap:tcp:127.0.0.1:"))
    {
        return port_str.parse::<u16>().is_ok_and(|port| port > 0);
    }
    false
}

fn contains_css_function(lower: &str, name: &str) -> bool {
    let mut search_from = 0;
    while let Some(rel) = lower[search_from..].find(name) {
        let abs = search_from + rel;
        let boundary_ok = abs == 0
            || !lower.as_bytes()[abs - 1].is_ascii_alphanumeric()
                && lower.as_bytes()[abs - 1] != b'-'
                && lower.as_bytes()[abs - 1] != b'_';
        if boundary_ok {
            let after = lower[abs + name.len()..].trim_start();
            if after.starts_with('(') {
                return true;
            }
        }
        search_from = abs + name.len();
    }
    false
}

pub fn contains_unsafe_css(raw: &str) -> Option<&'static str> {
    let lower = raw.to_ascii_lowercase();
    if contains_css_function(&lower, "url") {
        return Some("url(");
    }
    if contains_css_function(&lower, "expression") {
        return Some("expression(");
    }
    if lower.contains("@import") {
        return Some("@import");
    }
    if lower.contains("<script") {
        return Some("<script");
    }
    if lower.contains("javascript:") {
        return Some("javascript:");
    }
    if lower.contains("vbscript:") {
        return Some("vbscript:");
    }
    if lower.contains("behavior:") {
        return Some("behavior:");
    }
    if lower.contains("-moz-binding") {
        return Some("-moz-binding");
    }
    None
}

pub fn validate_nvtheme_payload(value: &serde_json::Value) -> Result<(), MarketplaceError> {
    let obj = value.as_object().ok_or_else(|| {
        MarketplaceError::Validation("nvtheme payload must be a JSON object".to_string())
    })?;

    let schema_ver = obj
        .get("schema_version")
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    if schema_ver != 1 {
        return Err(MarketplaceError::Validation(format!(
            "Unsupported nvtheme schema_version: {schema_ver} (expected 1)"
        )));
    }

    let theme_id = obj.get("id").and_then(|v| v.as_str()).unwrap_or_default();
    if !is_valid_package_id(theme_id) {
        return Err(MarketplaceError::Validation(
            "nvtheme.id must be a valid slug identifier".to_string(),
        ));
    }

    let variant = obj
        .get("variant")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if !matches!(variant, "dark" | "light" | "midnight" | "high-contrast") {
        return Err(MarketplaceError::Validation(format!(
            "Unsupported nvtheme variant: '{variant}'"
        )));
    }

    for section in [
        "ui_tokens",
        "syntax_tokens",
        "terminal_ansi",
        "icon_overrides",
    ] {
        if let Some(map_val) = obj.get(section) {
            let map = map_val.as_object().ok_or_else(|| {
                MarketplaceError::Validation(format!("nvtheme.{section} must be a key-value map"))
            })?;
            for (k, v) in map {
                let s = v.as_str().ok_or_else(|| {
                    MarketplaceError::Validation(format!("nvtheme.{section}.{k} must be a string"))
                })?;
                if let Some(pattern) = contains_unsafe_css(k).or_else(|| contains_unsafe_css(s)) {
                    return Err(MarketplaceError::SecurityViolation(format!(
                        "Unsafe CSS token '{pattern}' detected in nvtheme.{section}.{k}"
                    )));
                }
            }
        }
    }

    Ok(())
}

pub fn validate_package_manifest(manifest: &NvPkgManifest) -> Result<(), MarketplaceError> {
    if !is_valid_package_id(&manifest.id) {
        return Err(MarketplaceError::Validation(format!(
            "Invalid package id '{}'",
            manifest.id
        )));
    }
    if manifest.name.trim().is_empty() {
        return Err(MarketplaceError::Validation(
            "Package name must not be empty".to_string(),
        ));
    }
    if manifest.author.trim().is_empty() {
        return Err(MarketplaceError::Validation(
            "Package author must not be empty".to_string(),
        ));
    }
    if !is_valid_semver(&manifest.version) {
        return Err(MarketplaceError::Validation(format!(
            "Invalid semver version '{}'",
            manifest.version
        )));
    }

    for entry in &manifest.entry_paths {
        if contains_path_traversal_or_absolute(entry) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Disallowed entry path '{entry}' (path traversal or absolute path)"
            )));
        }
        if let Some(ext) = has_disallowed_entrypoint_extension(entry) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Disallowed executable/script entrypoint '{entry}' (.{ext})"
            )));
        }
    }

    let mut declared = HashSet::with_capacity(manifest.permissions.len());
    for perm in &manifest.permissions {
        let trimmed = perm.trim();
        if !is_known_permission(trimmed) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Unknown or disallowed permission '{perm}'"
            )));
        }
        declared.insert(trimmed);
    }

    for wasm_perm in &manifest.wasm_permissions {
        let trimmed = wasm_perm.trim();
        if !is_known_permission(trimmed) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Unknown WASM permission '{wasm_perm}'"
            )));
        }
        if !declared.contains(trimmed) {
            return Err(MarketplaceError::SecurityViolation(format!(
                "Undeclared WASM permission '{wasm_perm}' must be declared in manifest.permissions"
            )));
        }
    }

    if manifest.kind == PackageKind::Theme {
        let theme = manifest.nvtheme.as_ref().ok_or_else(|| {
            MarketplaceError::Validation(
                "Theme packages must include an nvtheme payload".to_string(),
            )
        })?;
        validate_nvtheme_payload(theme)?;
    } else if let Some(theme) = &manifest.nvtheme {
        validate_nvtheme_payload(theme)?;
    }

    Ok(())
}

pub fn scan_publish_request(req: &PublishRequest) -> Result<(), MarketplaceError> {
    validate_package_manifest(&req.manifest)?;

    if let Ok(serde_json::Value::Object(map)) =
        serde_json::from_str::<serde_json::Value>(&req.artifact_payload)
    {
        let declared: HashSet<&str> = req
            .manifest
            .permissions
            .iter()
            .map(|s| s.trim())
            .collect();

        for key in ["wasm_permissions", "required_permissions"] {
            if let Some(val) = map.get(key) {
                let perms = val.as_array().ok_or_else(|| {
                    MarketplaceError::Validation(format!(
                        "artifact_payload.{key} must be an array of strings"
                    ))
                })?;
                for item in perms {
                    let perm = item.as_str().ok_or_else(|| {
                        MarketplaceError::Validation(format!(
                            "artifact_payload.{key} entries must be strings"
                        ))
                    })?;
                    let trimmed = perm.trim();
                    if !is_known_permission(trimmed) {
                        return Err(MarketplaceError::SecurityViolation(format!(
                            "Unknown WASM permission '{perm}' in artifact payload"
                        )));
                    }
                    if !declared.contains(trimmed) {
                        return Err(MarketplaceError::SecurityViolation(format!(
                            "Undeclared WASM permission '{perm}' in artifact payload"
                        )));
                    }
                }
            }
        }
    }

    Ok(())
}

pub fn is_valid_ed25519_signature(sig: &str) -> bool {
    let trimmed = sig.trim();
    // 64-byte Ed25519 signature encoded as 128 hex characters
    if trimmed.len() == 128 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return true;
    }
    // 64-byte Ed25519 signature encoded as Base64 (88 chars with == padding or 86 chars unpadded)
    let is_valid_b64_char = |c: char| {
        c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '-' | '_')
    };
    if trimmed.len() == 88 && trimmed.ends_with("==") {
        return trimmed[..86].chars().all(is_valid_b64_char);
    }
    if trimmed.len() == 86 {
        return trimmed.chars().all(is_valid_b64_char);
    }
    false
}

pub struct SignatureMetadata<'a> {
    pub package_id: &'a str,
    pub version: &'a str,
    pub sha256: &'a str,
    pub ed25519_signature: &'a str,
    pub public_key_id: &'a str,
    pub artifact_payload: &'a str,
}

pub trait SignatureVerifier: Send + Sync {
    fn verify(&self, meta: &SignatureMetadata<'_>) -> Result<PackageTrustStatus, MarketplaceError>;
}

#[derive(Default)]
pub struct DefaultSignatureVerifier;

impl SignatureVerifier for DefaultSignatureVerifier {
    fn verify(&self, meta: &SignatureMetadata<'_>) -> Result<PackageTrustStatus, MarketplaceError> {
        let sha = meta.sha256.trim();
        if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(MarketplaceError::InvalidSignature(
                "sha256 must be a 64-character hex digest".to_string(),
            ));
        }

        if !is_valid_ed25519_signature(meta.ed25519_signature) {
            return Err(MarketplaceError::InvalidSignature(
                "ed25519_signature must be a 64-byte signature in hex (128 chars) or base64 (86/88 chars)".to_string(),
            ));
        }

        let key_id = meta.public_key_id.trim();
        if key_id.is_empty()
            || key_id.len() > 128
            || !key_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':'))
        {
            return Err(MarketplaceError::InvalidSignature(
                "public_key_id must be a non-empty valid key identifier".to_string(),
            ));
        }

        if meta.artifact_payload.is_empty() {
            return Err(MarketplaceError::InvalidSignature(
                "artifact_payload must not be empty".to_string(),
            ));
        }

        if key_id.starts_with("noven-verified-") {
            Ok(PackageTrustStatus::Verified)
        } else {
            Ok(PackageTrustStatus::Community)
        }
    }
}
