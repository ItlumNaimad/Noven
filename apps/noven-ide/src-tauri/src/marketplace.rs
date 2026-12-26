use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::State;

pub const CACHE_DIR_ENV: &str = "NOVEN_MARKETPLACE_CACHE_DIR";
pub const MARKETPLACE_URL_ENV: &str = "NOVEN_MARKETPLACE_URL";
pub const DEFAULT_MARKETPLACE_URL: &str = "http://127.0.0.1:48910/v1/packages";
pub const THEMES_DIR_ENV: &str = "NOVEN_THEMES_DIR";
pub const EXTENSIONS_DIR_ENV: &str = "NOVEN_EXTENSIONS_DIR";
pub const CATALOG_CACHE_FILE: &str = "catalog.json";
pub const CATALOG_ETAG_FILE: &str = "catalog.etag";
const REMOTE_SYNC_TIMEOUT_SECS: u64 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrustLevel {
    Verified,
    Community,
    LocalUnverified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarketplaceCategory {
    Theme,
    LanguagePack,
    Extension,
    SnippetPack,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PackageSignatureMeta {
    pub sha256: String,
    pub ed25519_signature: String,
    pub public_key_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MarketplaceCatalogItem {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub description: String,
    pub category: MarketplaceCategory,
    pub trust_level: TrustLevel,
    #[serde(default)]
    pub downloads: u64,
    #[serde(default)]
    pub signature: Option<PackageSignatureMeta>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CatalogCacheEntry {
    #[serde(default)]
    pub etag: Option<String>,
    pub updated_at: String,
    pub items: Vec<MarketplaceCatalogItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MarketplaceSyncResult {
    /// One of: "remote" | "cache_304" | "offline_cache"
    pub source: String,
    pub not_modified: bool,
    pub items: Vec<MarketplaceCatalogItem>,
    #[serde(default)]
    pub etag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstallPackageResult {
    pub package_id: String,
    pub kind: String,
    pub installed_path: String,
    pub sha256: String,
    pub installed_at: String,
}

#[derive(Debug, Clone, Deserialize)]
struct RemotePackageSummary {
    id: String,
    name: String,
    author: String,
    #[serde(default)]
    description: String,
    kind: MarketplaceCategory,
    latest_version: String,
    trust_status: TrustLevel,
    #[serde(default)]
    downloads: u64,
}

impl From<RemotePackageSummary> for MarketplaceCatalogItem {
    fn from(summary: RemotePackageSummary) -> Self {
        Self {
            id: summary.id,
            name: summary.name,
            publisher: summary.author,
            version: summary.latest_version,
            description: summary.description,
            category: summary.kind,
            trust_level: summary.trust_status,
            downloads: summary.downloads,
            signature: None,
        }
    }
}

pub fn resolve_marketplace_base_url() -> String {
    if let Ok(raw) = std::env::var(MARKETPLACE_URL_ENV) {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    DEFAULT_MARKETPLACE_URL.to_string()
}

pub fn marketplace_themes_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os(THEMES_DIR_ENV) {
        let p = PathBuf::from(override_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("noven")
        .join("themes")
}

pub fn marketplace_extensions_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os(EXTENSIONS_DIR_ENV) {
        let p = PathBuf::from(override_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("noven")
        .join("extensions")
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeclarativeAsset {
    /// One of: "theme" | "grammar" | "language" | "snippet" | "icon_theme"
    pub kind: String,
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledMarketplacePackage {
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub description: String,
    pub category: MarketplaceCategory,
    pub trust_level: TrustLevel,
    pub source: String,
    pub sha256: String,
    pub assets: Vec<DeclarativeAsset>,
    pub installed_at: String,
}

pub fn marketplace_cache_dir() -> PathBuf {
    if let Some(override_dir) = std::env::var_os(CACHE_DIR_ENV) {
        let p = PathBuf::from(override_dir);
        if !p.as_os_str().is_empty() {
            return p;
        }
    }
    dirs::data_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("noven")
        .join("marketplace-cache")
}

pub fn write_catalog_cache_to_dir(
    dir: &Path,
    items: &[MarketplaceCatalogItem],
    etag: Option<&str>,
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create marketplace cache dir {}: {e}", dir.display()))?;

    let normalized_etag = etag
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let entry = CatalogCacheEntry {
        etag: normalized_etag.clone(),
        updated_at: Utc::now().to_rfc3339(),
        items: items.to_vec(),
    };

    let json_path = dir.join(CATALOG_CACHE_FILE);
    let serialized = serde_json::to_string_pretty(&entry)
        .map_err(|e| format!("Failed to serialize catalog cache: {e}"))?;
    fs::write(&json_path, serialized)
        .map_err(|e| format!("Failed to write catalog cache {}: {e}", json_path.display()))?;

    let etag_path = dir.join(CATALOG_ETAG_FILE);
    if let Some(tag) = normalized_etag {
        fs::write(&etag_path, tag)
            .map_err(|e| format!("Failed to write ETag sidecar {}: {e}", etag_path.display()))?;
    } else if etag_path.exists() {
        let _ = fs::remove_file(&etag_path);
    }

    Ok(json_path)
}

pub fn read_catalog_cache_from_dir(dir: &Path) -> Option<CatalogCacheEntry> {
    let json_path = dir.join(CATALOG_CACHE_FILE);
    let raw = fs::read_to_string(&json_path).ok()?;
    let mut entry: CatalogCacheEntry = serde_json::from_str(&raw).ok()?;

    if entry.etag.is_none() {
        let etag_path = dir.join(CATALOG_ETAG_FILE);
        if let Ok(sidecar) = fs::read_to_string(&etag_path) {
            let trimmed = sidecar.trim();
            if !trimmed.is_empty() {
                entry.etag = Some(trimmed.to_string());
            }
        }
    }

    Some(entry)
}

pub fn write_catalog_cache(
    items: &[MarketplaceCatalogItem],
    etag: Option<&str>,
) -> Result<PathBuf, String> {
    let dir = marketplace_cache_dir();
    write_catalog_cache_to_dir(&dir, items, etag)
}

pub fn read_catalog_cache() -> Option<CatalogCacheEntry> {
    let dir = marketplace_cache_dir();
    read_catalog_cache_from_dir(&dir)
}

/// Pure-Rust FIPS 180-4 SHA-256 digest helper (lowercase hex) to avoid extra crate dependencies.
pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1,
        0x923f_82a4, 0xab1c_5ed5, 0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3,
        0x72be_5d74, 0x80de_b1fe, 0x9bdc_06a7, 0xc19b_f174, 0xe49b_69c1, 0xefbe_4786,
        0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f, 0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da,
        0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7, 0xc6e0_0bf3, 0xd5a7_9147,
        0x06ca_6351, 0x1429_2967, 0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc, 0x5338_0d13,
        0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85, 0xa2bf_e8a1, 0xa81a_664b,
        0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070,
        0x19a4_c116, 0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a,
        0x5b9c_ca4f, 0x682e_6ff3, 0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208,
        0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7, 0xc671_78f2,
    ];

    let mut h: [u32; 8] = [
        0x6a09_e667, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a,
        0x510e_527f, 0x9b05_688c, 0x1f83_d9ab, 0x5be0_cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = data.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, slot) in w.iter_mut().take(16).enumerate() {
            let off = i * 4;
            *slot = u32::from_be_bytes([chunk[off], chunk[off + 1], chunk[off + 2], chunk[off + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = String::with_capacity(64);
    for word in h {
        out.push_str(&format!("{word:08x}"));
    }
    out
}

pub fn verify_package_signature_meta(
    meta: &PackageSignatureMeta,
    payload_bytes: Option<&[u8]>,
) -> Result<TrustLevel, String> {
    let sha = meta.sha256.trim();
    if sha.len() != 64 || !sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid SHA-256 digest: expected 64 hexadecimal characters".to_string());
    }

    if let Some(bytes) = payload_bytes {
        let computed = sha256_hex(bytes);
        if !computed.eq_ignore_ascii_case(sha) {
            return Err(format!(
                "SHA-256 mismatch: expected {}, got {computed}",
                sha.to_ascii_lowercase()
            ));
        }
    }

    let sig = meta.ed25519_signature.trim();
    if sig.len() < 64
        || !sig
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '=' | '-' | '_'))
    {
        return Err(
            "Invalid Ed25519 signature metadata: expected >= 64 base64/hex characters".to_string(),
        );
    }

    let key_id = meta.public_key_id.trim();
    if key_id.is_empty() || key_id.contains("..") {
        return Err("Invalid public_key_id in signature metadata".to_string());
    }

    if key_id.starts_with("noven-verified-") {
        Ok(TrustLevel::Verified)
    } else {
        Ok(TrustLevel::Community)
    }
}

const FORBIDDEN_CODE_EXTENSIONS: &[&str] = &[
    "js", "mjs", "cjs", "ts", "mts", "cts", "jsx", "tsx", "exe", "dll", "so", "dylib", "wasm",
    "node", "sh", "bat", "cmd", "ps1", "py",
];

fn validate_relative_declarative_path(raw_path: &str) -> Result<String, String> {
    let p = raw_path.trim();
    if p.is_empty() || p.contains('\0') {
        return Err(format!("Invalid empty or NUL path in VSIX manifest: '{raw_path}'"));
    }
    if p.starts_with('/') || p.starts_with('\\') {
        return Err(format!("Rejected absolute path in VSIX manifest: '{p}'"));
    }
    let bytes = p.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!("Rejected absolute Windows path in VSIX manifest: '{p}'"));
    }
    if p.split(['/', '\\']).any(|seg| seg == "..") {
        return Err(format!("Rejected path traversal in VSIX manifest: '{p}'"));
    }

    let lower = p.to_ascii_lowercase();
    if let Some(dot_idx) = lower.rfind('.') {
        let ext = &lower[dot_idx + 1..];
        if FORBIDDEN_CODE_EXTENSIONS.contains(&ext) {
            return Err(format!(
                "Rejected executable/script file '.{ext}' in declarative VSIX manifest: '{p}'"
            ));
        }
    }

    Ok(p.replace('\\', "/").trim_start_matches("./").to_string())
}

fn has_non_empty_code_entry(obj: &serde_json::Map<String, serde_json::Value>, key: &str) -> bool {
    match obj.get(key) {
        None | Some(serde_json::Value::Null) => false,
        Some(serde_json::Value::String(s)) => !s.trim().is_empty(),
        Some(_) => true,
    }
}

fn reject_code_activation_events(
    obj: &serde_json::Map<String, serde_json::Value>,
) -> Result<(), String> {
    let Some(val) = obj.get("activationEvents") else {
        return Ok(());
    };
    let arr = val
        .as_array()
        .ok_or_else(|| "VSIX activationEvents must be an array".to_string())?;
    for event in arr {
        let s = event
            .as_str()
            .ok_or_else(|| "VSIX activationEvents entries must be strings".to_string())?
            .trim();
        if !s.is_empty() {
            return Err(format!(
                "Rejected activationEvents code hook '{s}': only declarative packages without runtime code are allowed"
            ));
        }
    }
    Ok(())
}

fn collect_declarative_assets(
    obj: &serde_json::Map<String, serde_json::Value>,
) -> Result<Vec<DeclarativeAsset>, String> {
    let mut assets = Vec::new();
    let mut seen_paths = HashSet::new();

    let mut push_asset =
        |kind: &str, id: Option<String>, label: Option<String>, raw_path: &str| -> Result<(), String> {
            let safe_path = validate_relative_declarative_path(raw_path)?;
            if seen_paths.insert(format!("{kind}:{safe_path}")) {
                assets.push(DeclarativeAsset {
                    kind: kind.to_string(),
                    id,
                    label,
                    path: safe_path,
                });
            }
            Ok(())
        };

    // Validate optional file listing arrays used by packaged manifests
    for list_key in ["files", "entry_paths", "entries"] {
        if let Some(arr) = obj.get(list_key).and_then(|v| v.as_array()) {
            for item in arr {
                let raw = match item {
                    serde_json::Value::String(s) => s.as_str(),
                    serde_json::Value::Object(map) => {
                        map.get("path").and_then(|v| v.as_str()).unwrap_or_default()
                    }
                    _ => {
                        return Err(format!(
                            "VSIX '{list_key}' entries must be strings or objects with a 'path'"
                        ));
                    }
                };
                validate_relative_declarative_path(raw)?;
            }
        }
    }

    if let Some(contributes) = obj.get("contributes").and_then(|v| v.as_object()) {
        let sections = [
            ("themes", "theme"),
            ("grammars", "grammar"),
            ("iconThemes", "icon_theme"),
            ("productIconThemes", "icon_theme"),
            ("snippets", "snippet"),
        ];

        for (section_key, asset_kind) in sections {
            if let Some(entries) = contributes.get(section_key).and_then(|v| v.as_array()) {
                for entry in entries {
                    let map = entry.as_object().ok_or_else(|| {
                        format!("contributes.{section_key} entries must be JSON objects")
                    })?;
                    let path = map
                        .get("path")
                        .and_then(|v| v.as_str())
                        .ok_or_else(|| {
                            format!("contributes.{section_key} entry is missing string 'path'")
                        })?;
                    let id = map
                        .get("id")
                        .or_else(|| map.get("scopeName"))
                        .and_then(|v| v.as_str())
                        .map(str::to_string);
                    let label = map
                        .get("label")
                        .or_else(|| map.get("language"))
                        .and_then(|v| v.as_str())
                        .map(str::to_string);
                    push_asset(asset_kind, id, label, path)?;
                }
            }
        }

        if let Some(languages) = contributes.get("languages").and_then(|v| v.as_array()) {
            for lang in languages {
                let map = lang
                    .as_object()
                    .ok_or_else(|| "contributes.languages entries must be JSON objects".to_string())?;
                if let Some(cfg_path) = map.get("configuration").and_then(|v| v.as_str()) {
                    let id = map.get("id").and_then(|v| v.as_str()).map(str::to_string);
                    push_asset("language", id, None, cfg_path)?;
                }
            }
        }
    }

    Ok(assets)
}

fn infer_category_from_assets(assets: &[DeclarativeAsset]) -> MarketplaceCategory {
    let has_theme = assets.iter().any(|a| a.kind == "theme" || a.kind == "icon_theme");
    let has_grammar_or_lang = assets.iter().any(|a| a.kind == "grammar" || a.kind == "language");
    let has_snippet = assets.iter().any(|a| a.kind == "snippet");

    if has_theme && !has_grammar_or_lang {
        MarketplaceCategory::Theme
    } else if has_grammar_or_lang {
        MarketplaceCategory::LanguagePack
    } else if has_snippet {
        MarketplaceCategory::SnippetPack
    } else {
        MarketplaceCategory::Extension
    }
}

/// Parses and validates a declarative `.vsix` JSON manifest, rejecting any JS/native code hooks
/// and path traversal attempts. Valid declarative packages are tagged `TrustLevel::LocalUnverified`.
pub fn import_vsix_manifest_impl(manifest_json: &str) -> Result<InstalledMarketplacePackage, String> {
    let trimmed = manifest_json.trim();
    if trimmed.is_empty() {
        return Err("VSIX manifest JSON cannot be empty".to_string());
    }

    let value: serde_json::Value = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid VSIX manifest JSON: {e}"))?;
    let obj = value
        .as_object()
        .ok_or_else(|| "VSIX manifest root must be a JSON object".to_string())?;

    if has_non_empty_code_entry(obj, "main") {
        return Err(
            "Rejected VSIX manifest containing 'main' entrypoint: executable JS code is not permitted"
                .to_string(),
        );
    }
    if has_non_empty_code_entry(obj, "browser") {
        return Err(
            "Rejected VSIX manifest containing 'browser' entrypoint: executable JS code is not permitted"
                .to_string(),
        );
    }
    reject_code_activation_events(obj)?;

    let assets = collect_declarative_assets(obj)?;
    if assets.is_empty() {
        return Err(
            "VSIX manifest must declare at least one supported asset (themes, grammars, languages, snippets, or iconThemes)"
                .to_string(),
        );
    }

    let raw_name = obj
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "VSIX manifest is missing non-empty 'name'".to_string())?;

    let publisher = obj
        .get("publisher")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("local")
        .to_string();

    let id = obj
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("{publisher}.{raw_name}"));

    if id.contains("..") || id.contains('/') || id.contains('\\') {
        return Err(format!("Invalid package identifier in VSIX manifest: '{id}'"));
    }

    let display_name = obj
        .get("displayName")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(raw_name)
        .to_string();

    let version = obj
        .get("version")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("0.1.0")
        .to_string();

    let description = obj
        .get("description")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("Imported declarative VSIX package")
        .to_string();

    let category = infer_category_from_assets(&assets);
    let sha256 = sha256_hex(trimmed.as_bytes());

    Ok(InstalledMarketplacePackage {
        id,
        name: display_name,
        publisher,
        version,
        description,
        category,
        trust_level: TrustLevel::LocalUnverified,
        source: "vsix_declarative".to_string(),
        sha256,
        assets,
        installed_at: Utc::now().to_rfc3339(),
    })
}

pub fn default_catalog_items() -> Vec<MarketplaceCatalogItem> {
    vec![
        MarketplaceCatalogItem {
            id: "noven.pack.godot-csharp".to_string(),
            name: "Godot & C# Pack".to_string(),
            publisher: "Noven Team".to_string(),
            version: "1.0.0".to_string(),
            description: "GDScript (tcp :6005) & C# toolchain support for Noven IDE".to_string(),
            category: MarketplaceCategory::LanguagePack,
            trust_level: TrustLevel::Verified,
            downloads: 1420,
            signature: None,
        },
        MarketplaceCatalogItem {
            id: "noven.pack.cpp-cmake".to_string(),
            name: "C/C++ & CMake Pack".to_string(),
            publisher: "Noven Team".to_string(),
            version: "1.0.0".to_string(),
            description: "clangd, lldb-dap, and compile_commands.json integration".to_string(),
            category: MarketplaceCategory::LanguagePack,
            trust_level: TrustLevel::Verified,
            downloads: 980,
            signature: None,
        },
        MarketplaceCatalogItem {
            id: "noven.pack.go-devops".to_string(),
            name: "Go & DevOps Pack".to_string(),
            publisher: "Noven Team".to_string(),
            version: "1.0.0".to_string(),
            description: "gopls, dlv dap, YAML schemas, and Dockerfile support".to_string(),
            category: MarketplaceCategory::LanguagePack,
            trust_level: TrustLevel::Verified,
            downloads: 860,
            signature: None,
        },
        MarketplaceCatalogItem {
            id: "community.theme.obsidian-amber".to_string(),
            name: "Obsidian Amber Theme".to_string(),
            publisher: "community".to_string(),
            version: "0.4.0".to_string(),
            description: "Declarative dark theme tuned for long NovumText sessions".to_string(),
            category: MarketplaceCategory::Theme,
            trust_level: TrustLevel::Community,
            downloads: 310,
            signature: None,
        },
    ]
}

pub fn filter_catalog_items(
    items: &[MarketplaceCatalogItem],
    query: Option<&str>,
    category: Option<MarketplaceCategory>,
) -> Vec<MarketplaceCatalogItem> {
    let needle = query.unwrap_or_default().trim().to_ascii_lowercase();
    let mut results: Vec<MarketplaceCatalogItem> = items
        .iter()
        .filter(|item| category.is_none() || category == Some(item.category))
        .filter(|item| {
            needle.is_empty()
                || item.id.to_ascii_lowercase().contains(&needle)
                || item.name.to_ascii_lowercase().contains(&needle)
                || item.publisher.to_ascii_lowercase().contains(&needle)
                || item.description.to_ascii_lowercase().contains(&needle)
        })
        .cloned()
        .collect();
    results.sort_by(|a, b| b.downloads.cmp(&a.downloads).then_with(|| a.id.cmp(&b.id)));
    results
}

pub struct MarketplaceState {
    catalog: Mutex<Vec<MarketplaceCatalogItem>>,
    installed: Mutex<Vec<InstalledMarketplacePackage>>,
}

impl Default for MarketplaceState {
    fn default() -> Self {
        Self::with_defaults()
    }
}

impl MarketplaceState {
    pub fn new() -> Self {
        let items = read_catalog_cache()
            .map(|c| c.items)
            .filter(|v| !v.is_empty())
            .unwrap_or_else(default_catalog_items);
        Self {
            catalog: Mutex::new(items),
            installed: Mutex::new(Vec::new()),
        }
    }

    pub fn with_defaults() -> Self {
        Self {
            catalog: Mutex::new(default_catalog_items()),
            installed: Mutex::new(Vec::new()),
        }
    }

    pub fn search_impl(
        &self,
        query: Option<&str>,
        category: Option<MarketplaceCategory>,
    ) -> Vec<MarketplaceCatalogItem> {
        let guard = self.catalog.lock().unwrap_or_else(|e| e.into_inner());
        filter_catalog_items(&guard, query, category)
    }

    pub fn import_vsix_impl(
        &self,
        manifest_json: &str,
    ) -> Result<InstalledMarketplacePackage, String> {
        let pkg = import_vsix_manifest_impl(manifest_json)?;
        let mut guard = self.installed.lock().unwrap_or_else(|e| e.into_inner());
        guard.retain(|existing| existing.id != pkg.id);
        guard.push(pkg.clone());
        Ok(pkg)
    }

    pub fn list_installed_impl(&self) -> Vec<InstalledMarketplacePackage> {
        let guard = self.installed.lock().unwrap_or_else(|e| e.into_inner());
        guard.clone()
    }

    fn current_catalog_snapshot(&self) -> Vec<MarketplaceCatalogItem> {
        let guard = self.catalog.lock().unwrap_or_else(|e| e.into_inner());
        guard.clone()
    }

    fn replace_catalog(&self, items: Vec<MarketplaceCatalogItem>) {
        let mut guard = self.catalog.lock().unwrap_or_else(|e| e.into_inner());
        *guard = items;
    }
}

fn parse_remote_catalog_items(body: &str) -> Result<Vec<MarketplaceCatalogItem>, String> {
    if let Ok(items) = serde_json::from_str::<Vec<MarketplaceCatalogItem>>(body) {
        return Ok(items);
    }
    if let Ok(summaries) = serde_json::from_str::<Vec<RemotePackageSummary>>(body) {
        return Ok(summaries.into_iter().map(Into::into).collect());
    }
    Err("Failed to parse remote marketplace catalog JSON".to_string())
}

fn build_offline_fallback(
    state: &MarketplaceState,
    cached: Option<CatalogCacheEntry>,
    warning: String,
) -> MarketplaceSyncResult {
    let (items, etag) = match cached {
        Some(entry) if !entry.items.is_empty() => {
            state.replace_catalog(entry.items.clone());
            (entry.items, entry.etag)
        }
        Some(entry) => (state.current_catalog_snapshot(), entry.etag),
        None => (state.current_catalog_snapshot(), None),
    };

    MarketplaceSyncResult {
        source: "offline_cache".to_string(),
        not_modified: false,
        items,
        etag,
        warning: Some(warning),
    }
}

pub async fn marketplace_sync_remote_with_cache_dir(
    state: &MarketplaceState,
    url: &str,
    cache_dir: &Path,
) -> MarketplaceSyncResult {
    let cached = read_catalog_cache_from_dir(cache_dir);
    let cached_etag = cached.as_ref().and_then(|c| c.etag.clone());

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(REMOTE_SYNC_TIMEOUT_SECS))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            return build_offline_fallback(
                state,
                cached,
                format!("Failed to initialize HTTP client: {err}"),
            );
        }
    };

    let mut req = client.get(url);
    if let Some(ref etag) = cached_etag {
        req = req.header(reqwest::header::IF_NONE_MATCH, etag);
    }

    let response = match req.send().await {
        Ok(resp) => resp,
        Err(err) => {
            return build_offline_fallback(
                state,
                cached,
                format!("Marketplace unreachable ({url}): {err}"),
            );
        }
    };

    let status = response.status();
    let response_etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if status == reqwest::StatusCode::NOT_MODIFIED {
        let items = match cached {
            Some(ref entry) if !entry.items.is_empty() => {
                state.replace_catalog(entry.items.clone());
                entry.items.clone()
            }
            _ => state.current_catalog_snapshot(),
        };
        return MarketplaceSyncResult {
            source: "cache_304".to_string(),
            not_modified: true,
            items,
            etag: response_etag.or(cached_etag),
            warning: None,
        };
    }

    if !status.is_success() {
        return build_offline_fallback(
            state,
            cached,
            format!("Marketplace returned HTTP {status}"),
        );
    }

    let body = match response.text().await {
        Ok(text) => text,
        Err(err) => {
            return build_offline_fallback(
                state,
                cached,
                format!("Failed to read marketplace response body: {err}"),
            );
        }
    };

    let items = match parse_remote_catalog_items(&body) {
        Ok(parsed) => parsed,
        Err(err) => return build_offline_fallback(state, cached, err),
    };

    let warning = write_catalog_cache_to_dir(cache_dir, &items, response_etag.as_deref())
        .err()
        .map(|e| format!("Catalog synced but cache write failed: {e}"));
    state.replace_catalog(items.clone());

    MarketplaceSyncResult {
        source: "remote".to_string(),
        not_modified: false,
        items,
        etag: response_etag,
        warning,
    }
}

pub async fn marketplace_sync_remote_impl(
    state: &MarketplaceState,
    url: &str,
) -> MarketplaceSyncResult {
    let cache_dir = marketplace_cache_dir();
    marketplace_sync_remote_with_cache_dir(state, url, &cache_dir).await
}

pub fn validate_safe_package_id(package_id: &str) -> Result<String, String> {
    let trimmed = package_id.trim();
    if trimmed.is_empty() {
        return Err("Invalid package_id: must not be empty".to_string());
    }
    if trimmed.len() > 128 {
        return Err("Invalid package_id: exceeds maximum length of 128 characters".to_string());
    }
    if trimmed.contains('\0') || trimmed.chars().any(char::is_control) {
        return Err(format!(
            "Invalid package_id '{package_id}': contains NUL or control characters"
        ));
    }
    if trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains(':')
    {
        return Err(format!(
            "Invalid package_id '{package_id}': path traversal and separators are forbidden"
        ));
    }
    if trimmed.starts_with('.') {
        return Err(format!(
            "Invalid package_id '{package_id}': must not start with '.'"
        ));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(format!(
            "Invalid package_id '{package_id}': only ASCII alphanumeric, '.', '-', '_' are allowed"
        ));
    }
    Ok(trimmed.to_string())
}

fn contains_css_function(lower: &str, name: &str) -> bool {
    let mut search_from = 0;
    while let Some(rel) = lower[search_from..].find(name) {
        let abs = search_from + rel;
        let boundary_ok = abs == 0
            || (!lower.as_bytes()[abs - 1].is_ascii_alphanumeric()
                && lower.as_bytes()[abs - 1] != b'-'
                && lower.as_bytes()[abs - 1] != b'_');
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

fn find_unsafe_css_pattern(raw: &str) -> Option<&'static str> {
    let lower = raw.to_ascii_lowercase();
    if contains_css_function(&lower, "url") {
        return Some("url(");
    }
    if contains_css_function(&lower, "expression") {
        return Some("expression(");
    }
    [
        "@import",
        "<script",
        "javascript:",
        "vbscript:",
        "behavior:",
        "-moz-binding",
    ]
    .into_iter()
    .find(|&pattern| lower.contains(pattern))
}

fn scan_json_for_unsafe_css(value: &serde_json::Value) -> Result<(), String> {
    match value {
        serde_json::Value::String(s) => {
            if let Some(pat) = find_unsafe_css_pattern(s) {
                return Err(format!(
                    "Rejected theme payload: unsafe CSS injection pattern '{pat}' detected"
                ));
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                scan_json_for_unsafe_css(item)?;
            }
        }
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                if let Some(pat) = find_unsafe_css_pattern(k) {
                    return Err(format!(
                        "Rejected theme payload: unsafe CSS injection pattern '{pat}' detected in key '{k}'"
                    ));
                }
                scan_json_for_unsafe_css(v)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn scan_extension_payload_for_executables(value: &serde_json::Value) -> Result<(), String> {
    let obj = value
        .as_object()
        .ok_or_else(|| "Extension/pack payload JSON must be an object".to_string())?;

    for code_key in ["main", "browser", "module"] {
        if has_non_empty_code_entry(obj, code_key) {
            return Err(format!(
                "Rejected package containing '{code_key}' entrypoint: executable JS code is not permitted"
            ));
        }
    }
    reject_code_activation_events(obj)?;

    // Validates `files`, `entry_paths`, `entries`, and `contributes.*` paths against
    // path traversal and FORBIDDEN_CODE_EXTENSIONS.
    collect_declarative_assets(obj)?;

    for path_key in ["entrypoint", "script", "binary"] {
        if let Some(raw) = obj.get(path_key).and_then(|v| v.as_str()) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                validate_relative_declarative_path(trimmed)?;
                return Err(format!(
                    "Rejected package containing '{path_key}' executable field: '{trimmed}'"
                ));
            }
        }
    }

    Ok(())
}

pub fn marketplace_install_package_impl(
    kind: &str,
    package_id: &str,
    payload_json: &str,
    themes_dir_override: Option<&Path>,
    extensions_dir_override: Option<&Path>,
) -> Result<InstallPackageResult, String> {
    let safe_id = validate_safe_package_id(package_id)?;
    let trimmed_payload = payload_json.trim();
    if trimmed_payload.is_empty() {
        return Err("Package payload JSON cannot be empty".to_string());
    }

    let parsed: serde_json::Value = serde_json::from_str(trimmed_payload)
        .map_err(|e| format!("Invalid package payload JSON: {e}"))?;
    if !parsed.is_object() {
        return Err("Package payload JSON root must be an object".to_string());
    }

    let normalized_kind = kind.trim().to_ascii_lowercase();
    let (target_dir, file_name) = match normalized_kind.as_str() {
        "theme" => {
            scan_json_for_unsafe_css(&parsed)?;
            let dir = themes_dir_override
                .map(Path::to_path_buf)
                .unwrap_or_else(marketplace_themes_dir);
            (dir, format!("{safe_id}.nvtheme"))
        }
        "extension" | "pack" | "language_pack" | "snippet_pack" => {
            scan_extension_payload_for_executables(&parsed)?;
            let dir = extensions_dir_override
                .map(Path::to_path_buf)
                .unwrap_or_else(marketplace_extensions_dir);
            (dir, format!("{safe_id}.json"))
        }
        other => {
            return Err(format!(
                "Unsupported package kind '{other}': expected 'theme', 'extension', or 'pack'"
            ));
        }
    };

    fs::create_dir_all(&target_dir).map_err(|e| {
        format!(
            "Failed to create package install directory {}: {e}",
            target_dir.display()
        )
    })?;

    let target_path = target_dir.join(&file_name);
    let pretty = serde_json::to_string_pretty(&parsed)
        .map_err(|e| format!("Failed to serialize package payload: {e}"))?;
    fs::write(&target_path, &pretty)
        .map_err(|e| format!("Failed to write package file {}: {e}", target_path.display()))?;

    Ok(InstallPackageResult {
        package_id: safe_id,
        kind: normalized_kind,
        installed_path: target_path.to_string_lossy().to_string(),
        sha256: sha256_hex(pretty.as_bytes()),
        installed_at: Utc::now().to_rfc3339(),
    })
}

#[tauri::command]
pub async fn marketplace_sync_remote(
    url: Option<String>,
    state: State<'_, Arc<MarketplaceState>>,
) -> Result<MarketplaceSyncResult, String> {
    let target_url = url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(resolve_marketplace_base_url);
    Ok(marketplace_sync_remote_impl(state.inner().as_ref(), &target_url).await)
}

#[tauri::command]
pub fn marketplace_install_package(
    kind: String,
    package_id: String,
    payload_json: String,
) -> Result<InstallPackageResult, String> {
    marketplace_install_package_impl(&kind, &package_id, &payload_json, None, None)
}

#[tauri::command]
pub fn marketplace_search(
    query: Option<String>,
    category: Option<MarketplaceCategory>,
    state: State<'_, Arc<MarketplaceState>>,
) -> Vec<MarketplaceCatalogItem> {
    state.search_impl(query.as_deref(), category)
}

#[tauri::command]
pub fn marketplace_import_vsix(
    manifest_json: String,
    state: State<'_, Arc<MarketplaceState>>,
) -> Result<InstalledMarketplacePackage, String> {
    state.import_vsix_impl(&manifest_json)
}

#[tauri::command]
pub fn marketplace_list_installed(
    state: State<'_, Arc<MarketplaceState>>,
) -> Vec<InstalledMarketplacePackage> {
    state.list_installed_impl()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_cache_dir(tag: &str) -> PathBuf {
        std::env::temp_dir().join(format!("noven_marketplace_test_{tag}_{}", std::process::id()))
    }

    #[test]
    fn test_etag_catalog_cache_write_and_read() {
        let dir = temp_cache_dir("etag");
        let _ = fs::remove_dir_all(&dir);

        let items = default_catalog_items();
        let written = write_catalog_cache_to_dir(&dir, &items, Some("\"etag-v1-abc\"")).unwrap();
        assert!(written.is_file());
        assert!(dir.join(CATALOG_ETAG_FILE).is_file());

        let loaded = read_catalog_cache_from_dir(&dir).expect("cache should load");
        assert_eq!(loaded.etag.as_deref(), Some("\"etag-v1-abc\""));
        assert_eq!(loaded.items.len(), items.len());
        assert_eq!(loaded.items[0].id, items[0].id);

        // Sidecar fallback when JSON etag is absent
        let stripped = serde_json::json!({
            "updated_at": loaded.updated_at,
            "items": loaded.items,
        });
        fs::write(&written, serde_json::to_string(&stripped).unwrap()).unwrap();
        let loaded_sidecar = read_catalog_cache_from_dir(&dir).expect("sidecar should load");
        assert_eq!(loaded_sidecar.etag.as_deref(), Some("\"etag-v1-abc\""));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_sha256_and_signature_verification() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        let abc_hash = sha256_hex(b"abc");
        assert_eq!(
            abc_hash,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let verified_meta = PackageSignatureMeta {
            sha256: abc_hash.clone(),
            ed25519_signature: "a".repeat(128),
            public_key_id: "noven-verified-root".to_string(),
        };
        assert_eq!(
            verify_package_signature_meta(&verified_meta, Some(b"abc")),
            Ok(TrustLevel::Verified)
        );

        let community_meta = PackageSignatureMeta {
            sha256: abc_hash,
            ed25519_signature: "b".repeat(64),
            public_key_id: "author-key-42".to_string(),
        };
        assert_eq!(
            verify_package_signature_meta(&community_meta, Some(b"abc")),
            Ok(TrustLevel::Community)
        );

        assert!(verify_package_signature_meta(&community_meta, Some(b"tampered")).is_err());

        let bad_sig = PackageSignatureMeta {
            sha256: sha256_hex(b"abc"),
            ed25519_signature: "short".to_string(),
            public_key_id: "author-key-42".to_string(),
        };
        assert!(verify_package_signature_meta(&bad_sig, None).is_err());
    }

    #[test]
    fn test_vsix_rejects_js_executables_and_code_hooks() {
        let with_main = r#"{
            "name": "evil-ext",
            "publisher": "mallory",
            "version": "1.0.0",
            "main": "./out/extension.js",
            "contributes": { "themes": [{ "id": "t", "label": "T", "path": "themes/t.json" }] }
        }"#;
        assert!(import_vsix_manifest_impl(with_main).unwrap_err().contains("main"));

        let with_browser = r#"{
            "name": "evil-web",
            "version": "1.0.0",
            "browser": "./dist/web.js",
            "contributes": { "themes": [{ "id": "t", "label": "T", "path": "themes/t.json" }] }
        }"#;
        assert!(import_vsix_manifest_impl(with_browser).unwrap_err().contains("browser"));

        let with_activation = r#"{
            "name": "hook-ext",
            "version": "1.0.0",
            "activationEvents": ["onStartupFinished"],
            "contributes": { "themes": [{ "id": "t", "label": "T", "path": "themes/t.json" }] }
        }"#;
        assert!(import_vsix_manifest_impl(with_activation)
            .unwrap_err()
            .contains("activationEvents"));

        for bad_path in [
            "out/extension.js",
            "lib/helper.mjs",
            "lib/helper.cjs",
            "src/index.ts",
            "bin/tool.exe",
            "bin/lib.dll",
            "bin/lib.so",
            "bin/lib.dylib",
        ] {
            let manifest = serde_json::json!({
                "name": "bad-file",
                "version": "1.0.0",
                "files": [bad_path],
                "contributes": {
                    "themes": [{ "id": "t", "label": "T", "path": "themes/t.json" }]
                }
            })
            .to_string();
            let err = import_vsix_manifest_impl(&manifest).unwrap_err();
            assert!(
                err.contains("Rejected executable/script"),
                "expected rejection for {bad_path}, got: {err}"
            );
        }
    }

    #[test]
    fn test_vsix_rejects_path_traversal_and_absolute_paths() {
        for bad_path in [
            "../secret.json",
            "themes/../../evil.json",
            "..\\windows\\system.json",
            "/etc/passwd",
            "C:\\Windows\\theme.json",
            "themes/null\0.json",
        ] {
            let manifest = serde_json::json!({
                "name": "trav-ext",
                "version": "1.0.0",
                "contributes": {
                    "themes": [{ "id": "t", "label": "T", "path": bad_path }]
                }
            })
            .to_string();
            assert!(
                import_vsix_manifest_impl(&manifest).is_err(),
                "expected traversal/absolute rejection for {bad_path}"
            );
        }
    }

    #[test]
    fn test_vsix_imports_valid_declarative_theme_and_grammar_as_local_unverified() {
        let valid = r#"{
            "name": "nord-noven",
            "displayName": "Nord Declarative",
            "publisher": "alice",
            "version": "1.2.0",
            "description": "Theme and TextMate grammar",
            "activationEvents": [],
            "contributes": {
                "themes": [
                    { "id": "nord-dark", "label": "Nord Dark", "path": "./themes/nord-dark.json" }
                ],
                "grammars": [
                    { "language": "glsl", "scopeName": "source.glsl", "path": "syntaxes/glsl.tmLanguage.json" }
                ]
            }
        }"#;

        let state = MarketplaceState::with_defaults();
        let pkg = state.import_vsix_impl(valid).expect("valid declarative VSIX should import");
        assert_eq!(pkg.id, "alice.nord-noven");
        assert_eq!(pkg.trust_level, TrustLevel::LocalUnverified);
        assert_eq!(pkg.category, MarketplaceCategory::LanguagePack);
        assert_eq!(pkg.assets.len(), 2);
        assert_eq!(pkg.assets[0].path, "themes/nord-dark.json");
        assert_eq!(pkg.assets[1].path, "syntaxes/glsl.tmLanguage.json");
        assert_eq!(pkg.sha256.len(), 64);

        let installed = state.list_installed_impl();
        assert_eq!(installed.len(), 1);
        assert_eq!(installed[0].id, "alice.nord-noven");
    }

    #[test]
    fn test_marketplace_search_filtering() {
        let state = MarketplaceState::with_defaults();

        let all = state.search_impl(None, None);
        assert_eq!(all.len(), 4);

        let godot = state.search_impl(Some("GODOT"), None);
        assert_eq!(godot.len(), 1);
        assert_eq!(godot[0].id, "noven.pack.godot-csharp");

        let themes = state.search_impl(None, Some(MarketplaceCategory::Theme));
        assert_eq!(themes.len(), 1);
        assert_eq!(themes[0].id, "community.theme.obsidian-amber");

        let none = state.search_impl(Some("godot"), Some(MarketplaceCategory::Theme));
        assert!(none.is_empty());
    }

    #[test]
    fn test_resolve_marketplace_base_url_default_and_override() {
        let prev = std::env::var_os(MARKETPLACE_URL_ENV);
        std::env::remove_var(MARKETPLACE_URL_ENV);
        assert_eq!(resolve_marketplace_base_url(), DEFAULT_MARKETPLACE_URL);

        std::env::set_var(MARKETPLACE_URL_ENV, "  http://127.0.0.1:50001/v1/packages  ");
        assert_eq!(
            resolve_marketplace_base_url(),
            "http://127.0.0.1:50001/v1/packages"
        );

        std::env::set_var(MARKETPLACE_URL_ENV, "   ");
        assert_eq!(resolve_marketplace_base_url(), DEFAULT_MARKETPLACE_URL);

        if let Some(v) = prev {
            std::env::set_var(MARKETPLACE_URL_ENV, v);
        } else {
            std::env::remove_var(MARKETPLACE_URL_ENV);
        }
    }

    #[tokio::test]
    async fn test_sync_remote_200_304_etag_and_offline_fallback() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let dir = temp_cache_dir("sync_remote");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let url = format!("http://{addr}/v1/packages");

        let v1_items = vec![MarketplaceCatalogItem {
            id: "noven.theme.remote-v1".to_string(),
            name: "Remote Theme V1".to_string(),
            publisher: "Noven Team".to_string(),
            version: "1.0.0".to_string(),
            description: "Synced from local mock server".to_string(),
            category: MarketplaceCategory::Theme,
            trust_level: TrustLevel::Verified,
            downloads: 42,
            signature: None,
        }];
        let v1_body = serde_json::to_string(&v1_items).unwrap();

        let server_task = tokio::spawn(async move {
            // Request 1: no If-None-Match -> 200 OK with ETag "cat-v1"
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 4096];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]);
            assert!(!req.to_ascii_lowercase().contains("if-none-match:"));
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nETag: \"cat-v1\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                v1_body.len(),
                v1_body
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
            drop(sock);

            // Request 2: expects If-None-Match: "cat-v1" -> 304 Not Modified
            let (mut sock2, _) = listener.accept().await.unwrap();
            let mut buf2 = [0u8; 4096];
            let n2 = sock2.read(&mut buf2).await.unwrap();
            let req2 = String::from_utf8_lossy(&buf2[..n2]).to_ascii_lowercase();
            assert!(
                req2.contains("if-none-match: \"cat-v1\""),
                "expected If-None-Match header, got:\n{req2}"
            );
            let resp2 = "HTTP/1.1 304 Not Modified\r\nETag: \"cat-v1\"\r\nConnection: close\r\n\r\n";
            sock2.write_all(resp2.as_bytes()).await.unwrap();
            drop(sock2);
        });

        let state = MarketplaceState::with_defaults();

        // 1. Remote 200 OK populates cache & ETag sidecar
        let res1 = marketplace_sync_remote_with_cache_dir(&state, &url, &dir).await;
        assert_eq!(res1.source, "remote");
        assert!(!res1.not_modified);
        assert_eq!(res1.etag.as_deref(), Some("\"cat-v1\""));
        assert_eq!(res1.items.len(), 1);
        assert_eq!(res1.items[0].id, "noven.theme.remote-v1");
        assert!(res1.warning.is_none());
        assert!(dir.join(CATALOG_ETAG_FILE).is_file());

        // 2. Conditional request hits 304 Not Modified and reuses cache
        let res2 = marketplace_sync_remote_with_cache_dir(&state, &url, &dir).await;
        assert_eq!(res2.source, "cache_304");
        assert!(res2.not_modified);
        assert_eq!(res2.etag.as_deref(), Some("\"cat-v1\""));
        assert_eq!(res2.items.len(), 1);
        assert_eq!(res2.items[0].id, "noven.theme.remote-v1");
        assert!(res2.warning.is_none());

        server_task.await.unwrap();

        // 3. Offline fallback after server is gone returns cached catalog + warning
        let dead_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dead_port = dead_listener.local_addr().unwrap().port();
        drop(dead_listener);
        let dead_url = format!("http://127.0.0.1:{dead_port}/v1/packages");

        let res3 = marketplace_sync_remote_with_cache_dir(&state, &dead_url, &dir).await;
        assert_eq!(res3.source, "offline_cache");
        assert!(!res3.not_modified);
        assert_eq!(res3.etag.as_deref(), Some("\"cat-v1\""));
        assert_eq!(res3.items.len(), 1);
        assert_eq!(res3.items[0].id, "noven.theme.remote-v1");
        assert!(res3.warning.is_some());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_install_package_rejects_traversal_and_css_injection_and_js() {
        let themes_dir = temp_cache_dir("install_themes");
        let ext_dir = temp_cache_dir("install_exts");
        let _ = fs::remove_dir_all(&themes_dir);
        let _ = fs::remove_dir_all(&ext_dir);

        let clean_theme = serde_json::json!({
            "schema_version": 1,
            "id": "obsidian-amber",
            "name": "Obsidian Amber",
            "variant": "dark",
            "ui_tokens": {
                "--bg-primary": "#0a0a10",
                "--accent": "#f59e0b"
            }
        })
        .to_string();

        // Path traversal / separator / NUL rejections
        for bad_id in [
            "../evil",
            "a/b",
            "a\\b",
            "foo\0bar",
            ".hidden",
            "C:evil",
            "a..b",
            "",
        ] {
            let err = marketplace_install_package_impl(
                "theme",
                bad_id,
                &clean_theme,
                Some(&themes_dir),
                Some(&ext_dir),
            )
            .unwrap_err();
            assert!(
                err.contains("Invalid package_id"),
                "expected invalid package_id error for {bad_id:?}, got: {err}"
            );
        }

        // CSS injection rejections
        for bad_css in [
            "url(https://evil.test/leak.png)",
            "URL (data:image/svg+xml,evil)",
            "@import 'https://evil.test/x.css';",
            "expression(alert(1))",
            "<script>alert(1)</script>",
            "javascript:alert(1)",
        ] {
            let bad_theme = serde_json::json!({
                "schema_version": 1,
                "id": "evil-theme",
                "ui_tokens": { "--bg": bad_css }
            })
            .to_string();
            let err = marketplace_install_package_impl(
                "theme",
                "evil-theme",
                &bad_theme,
                Some(&themes_dir),
                Some(&ext_dir),
            )
            .unwrap_err();
            assert!(
                err.contains("CSS injection"),
                "expected CSS injection error for {bad_css:?}, got: {err}"
            );
        }

        // Executable / JS rejections for extension & pack
        let with_js_main = serde_json::json!({
            "name": "bad-ext",
            "main": "./dist/index.js"
        })
        .to_string();
        assert!(marketplace_install_package_impl(
            "extension",
            "bad.ext",
            &with_js_main,
            Some(&themes_dir),
            Some(&ext_dir),
        )
        .unwrap_err()
        .contains("main"));

        let with_exe_file = serde_json::json!({
            "name": "bad-pack",
            "files": ["bin/hook.exe"]
        })
        .to_string();
        assert!(marketplace_install_package_impl(
            "pack",
            "bad.pack",
            &with_exe_file,
            Some(&themes_dir),
            Some(&ext_dir),
        )
        .unwrap_err()
        .contains("Rejected executable/script"));

        // Clean disk install: theme -> <id>.nvtheme
        let theme_res = marketplace_install_package_impl(
            "theme",
            "community.theme.obsidian-amber",
            &clean_theme,
            Some(&themes_dir),
            Some(&ext_dir),
        )
        .expect("clean theme should install");
        let expected_theme_path = themes_dir.join("community.theme.obsidian-amber.nvtheme");
        assert!(expected_theme_path.is_file());
        assert_eq!(
            PathBuf::from(&theme_res.installed_path),
            expected_theme_path
        );
        assert_eq!(theme_res.sha256.len(), 64);

        // Clean disk install: pack -> <id>.json
        let clean_pack = serde_json::json!({
            "id": "noven.pack.godot-csharp",
            "name": "Godot & C# Pack",
            "version": "1.0.0",
            "contributes": {
                "grammars": [
                    { "language": "gdscript", "scopeName": "source.gdscript", "path": "syntaxes/gdscript.tmLanguage.json" }
                ]
            }
        })
        .to_string();
        let pack_res = marketplace_install_package_impl(
            "pack",
            "noven.pack.godot-csharp",
            &clean_pack,
            Some(&themes_dir),
            Some(&ext_dir),
        )
        .expect("clean pack should install");
        let expected_pack_path = ext_dir.join("noven.pack.godot-csharp.json");
        assert!(expected_pack_path.is_file());
        assert_eq!(PathBuf::from(&pack_res.installed_path), expected_pack_path);
        assert_eq!(pack_res.kind, "pack");

        let _ = fs::remove_dir_all(&themes_dir);
        let _ = fs::remove_dir_all(&ext_dir);
    }
}
