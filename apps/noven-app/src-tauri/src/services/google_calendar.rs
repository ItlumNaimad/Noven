//! Google Calendar OAuth 2.0 (PKCE S256) and incremental sync helpers.
//!
//! Security notes:
//! - Strictly contains NO hardcoded OAuth client secrets, API keys, or tokens.
//! - Users supply their own Google Cloud Desktop OAuth `client_id` at runtime.
//! - Uses RFC 7636 PKCE (`S256`) with a pure-Rust FIPS 180-4 SHA-256 implementation
//!   and loopback redirect URI (`http://127.0.0.1:{port}/callback`).

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::DateTime;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const GOOGLE_OAUTH_AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const GOOGLE_OAUTH_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
pub const DEFAULT_GOOGLE_CALENDAR_SCOPE: &str =
    "https://www.googleapis.com/auth/calendar.readonly";
pub const DEFAULT_LOOPBACK_PORT: u16 = 48921;
pub const GOOGLE_CALENDAR_SOURCE: &str = "google_calendar";

/// FIPS 180-4 SHA-256 initial hash values.
const SHA256_H0: [u32; 8] = [
    0x6a09_e667,
    0xbb67_ae85,
    0x3c6e_f372,
    0xa54f_f53a,
    0x510e_527f,
    0x9b05_688c,
    0x1f83_d9ab,
    0x5be0_cd19,
];

/// FIPS 180-4 SHA-256 round constants.
const SHA256_K: [u32; 64] = [
    0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1, 0x923f_82a4,
    0xab1c_5ed5, 0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3, 0x72be_5d74, 0x80de_b1fe,
    0x9bdc_06a7, 0xc19b_f174, 0xe49b_69c1, 0xefbe_4786, 0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f,
    0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da, 0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7,
    0xc6e0_0bf3, 0xd5a7_9147, 0x06ca_6351, 0x1429_2967, 0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc,
    0x5338_0d13, 0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85, 0xa2bf_e8a1, 0xa81a_664b,
    0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070, 0x19a4_c116,
    0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a, 0x5b9c_ca4f, 0x682e_6ff3,
    0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208, 0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7,
    0xc671_78f2,
];

/// Pure-Rust FIPS 180-4 SHA-256 digest.
pub fn sha256(data: &[u8]) -> [u8; 32] {
    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0x00);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let mut h = SHA256_H0;

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for (i, word) in w.iter_mut().take(16).enumerate() {
            let offset = i * 4;
            *word = u32::from_be_bytes([
                chunk[offset],
                chunk[offset + 1],
                chunk[offset + 2],
                chunk[offset + 3],
            ]);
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
                .wrapping_add(SHA256_K[i])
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

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

/// RFC 7636 PKCE pair generated for an OAuth 2.0 authorization request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PkcePair {
    pub code_verifier: String,
    pub code_challenge: String,
    pub code_challenge_method: String,
}

/// Computes `BASE64URL-ENCODE(SHA256(ASCII(verifier)))` without padding (RFC 7636 §4.2).
pub fn compute_pkce_challenge(verifier: &str) -> String {
    let digest = sha256(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// Generates a fresh 43-character RFC 7636 PKCE verifier/challenge pair using OS CSPRNG bytes.
pub fn generate_pkce_pair() -> PkcePair {
    let mut entropy = [0u8; 32];
    entropy[..16].copy_from_slice(Uuid::new_v4().as_bytes());
    entropy[16..].copy_from_slice(Uuid::new_v4().as_bytes());
    let code_verifier = URL_SAFE_NO_PAD.encode(entropy);
    let code_challenge = compute_pkce_challenge(&code_verifier);
    PkcePair {
        code_verifier,
        code_challenge,
        code_challenge_method: "S256".to_string(),
    }
}

/// Runtime-supplied Google OAuth 2.0 Desktop client configuration.
/// Never stores client secrets or tokens.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub loopback_port: u16,
    pub scopes: Vec<String>,
}

impl GoogleOAuthConfig {
    pub fn redirect_uri(&self) -> String {
        format!("http://127.0.0.1:{}/callback", self.loopback_port)
    }

    pub fn validate(&self) -> Result<(), String> {
        let client_id = self.client_id.trim();
        if client_id.is_empty() {
            return Err("client_id cannot be empty".to_string());
        }
        if client_id.chars().any(char::is_whitespace) {
            return Err("client_id cannot contain whitespace".to_string());
        }
        if client_id.starts_with("GOCSPX-") {
            return Err(
                "client_id must be an OAuth Client ID, not a client secret".to_string(),
            );
        }
        if self.loopback_port == 0 {
            return Err("loopback_port must be greater than 0".to_string());
        }
        if self.scopes.is_empty() {
            return Err("at least one OAuth scope is required".to_string());
        }
        for scope in &self.scopes {
            let trimmed = scope.trim();
            if trimmed.is_empty() || trimmed.chars().any(char::is_whitespace) {
                return Err("OAuth scopes must be non-empty without whitespace".to_string());
            }
        }
        Ok(())
    }
}

fn encode_query_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push('%');
                const HEX: &[u8; 16] = b"0123456789ABCDEF";
                out.push(HEX[(byte >> 4) as usize] as char);
                out.push(HEX[(byte & 0x0f) as usize] as char);
            }
        }
    }
    out
}

fn hex_value(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn decode_query_component(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' => {
                if i + 2 >= bytes.len() {
                    return Err("invalid percent-encoding in OAuth callback query".to_string());
                }
                let hi = hex_value(bytes[i + 1])
                    .ok_or_else(|| "invalid hex digit in OAuth callback query".to_string())?;
                let lo = hex_value(bytes[i + 2])
                    .ok_or_else(|| "invalid hex digit in OAuth callback query".to_string())?;
                out.push((hi << 4) | lo);
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|_| "OAuth callback query is not valid UTF-8".to_string())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Builds a Google OAuth 2.0 v2 authorization URL with loopback redirect and PKCE S256.
pub fn build_oauth_auth_url(
    config: &GoogleOAuthConfig,
    state: &str,
    code_challenge: &str,
) -> Result<String, String> {
    config.validate()?;
    let state = state.trim();
    if state.is_empty() {
        return Err("OAuth state cannot be empty".to_string());
    }
    let code_challenge = code_challenge.trim();
    if code_challenge.is_empty() {
        return Err("PKCE code_challenge cannot be empty".to_string());
    }

    let redirect_uri = config.redirect_uri();
    let scope_value = config
        .scopes
        .iter()
        .map(|s| s.trim())
        .collect::<Vec<_>>()
        .join(" ");

    let params = [
        ("client_id", config.client_id.trim()),
        ("redirect_uri", redirect_uri.as_str()),
        ("response_type", "code"),
        ("scope", scope_value.as_str()),
        ("state", state),
        ("code_challenge", code_challenge),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        ("prompt", "consent"),
    ];

    let query = params
        .iter()
        .map(|(k, v)| format!("{}={}", encode_query_component(k), encode_query_component(v)))
        .collect::<Vec<_>>()
        .join("&");

    Ok(format!("{GOOGLE_OAUTH_AUTH_ENDPOINT}?{query}"))
}

/// Validates CSRF `state` and extracts the authorization `code` (or surfaces any OAuth `error`).
pub fn parse_oauth_callback_query(query: &str, expected_state: &str) -> Result<String, String> {
    if expected_state.trim().is_empty() {
        return Err("expected_state cannot be empty".to_string());
    }

    let raw_query = query.strip_prefix('?').unwrap_or(query);
    let mut state: Option<String> = None;
    let mut code: Option<String> = None;
    let mut error: Option<String> = None;
    let mut error_description: Option<String> = None;

    for pair in raw_query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (raw_k, raw_v) = pair.split_once('=').unwrap_or((pair, ""));
        let key = decode_query_component(raw_k)?;
        let val = decode_query_component(raw_v)?;
        match key.as_str() {
            "state" => state = Some(val),
            "code" => code = Some(val),
            "error" => error = Some(val),
            "error_description" => error_description = Some(val),
            _ => {}
        }
    }

    match state {
        Some(ref received) if constant_time_eq(received.as_bytes(), expected_state.as_bytes()) => {}
        Some(_) => return Err("CSRF state mismatch in OAuth callback".to_string()),
        None => return Err("Missing CSRF state in OAuth callback".to_string()),
    }

    if let Some(err) = error {
        return match error_description.filter(|d| !d.trim().is_empty()) {
            Some(desc) => Err(format!("OAuth error: {err} ({desc})")),
            None => Err(format!("OAuth error: {err}")),
        };
    }

    match code {
        Some(c) if !c.trim().is_empty() => Ok(c),
        _ => Err("Missing authorization code in OAuth callback".to_string()),
    }
}

/// Google Calendar API v3 event timestamp payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoogleDateTimeDto {
    #[serde(rename = "dateTime", default)]
    pub date_time: Option<String>,
    #[serde(default)]
    pub date: Option<String>,
    #[serde(rename = "timeZone", default)]
    pub time_zone: Option<String>,
}

/// Subset of Google Calendar API v3 Event resource needed for Noven sync.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoogleCalendarEventDto {
    pub id: String,
    #[serde(default)]
    pub etag: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub start: Option<GoogleDateTimeDto>,
    #[serde(default)]
    pub end: Option<GoogleDateTimeDto>,
    #[serde(default)]
    pub updated: Option<String>,
}

/// Normalized event representation stored/synced in Noven.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MappedCalendarEvent {
    pub source: String,
    pub google_event_id: String,
    pub etag: Option<String>,
    pub title: String,
    pub description: String,
    pub start_iso: String,
    pub end_iso: String,
    pub all_day: bool,
    pub location: String,
    pub cancelled: bool,
}

fn non_empty(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|s| !s.is_empty())
}

/// Maps a Google Calendar API v3 event DTO into Noven's normalized calendar event shape.
pub fn map_google_event_to_noven(
    dto: &GoogleCalendarEventDto,
) -> Result<MappedCalendarEvent, String> {
    let google_event_id = dto.id.trim();
    if google_event_id.is_empty() {
        return Err("Google Calendar event id cannot be empty".to_string());
    }

    let cancelled = dto
        .status
        .as_deref()
        .map(|s| s.eq_ignore_ascii_case("cancelled"))
        .unwrap_or(false);

    let (start_iso, end_iso, all_day) = match (&dto.start, &dto.end) {
        (Some(start), end_opt) => {
            if let Some(dt) = non_empty(&start.date_time) {
                let end_iso = end_opt
                    .as_ref()
                    .and_then(|e| non_empty(&e.date_time))
                    .unwrap_or(dt)
                    .to_string();
                (dt.to_string(), end_iso, false)
            } else if let Some(date) = non_empty(&start.date) {
                let end_iso = end_opt
                    .as_ref()
                    .and_then(|e| non_empty(&e.date))
                    .unwrap_or(date)
                    .to_string();
                (date.to_string(), end_iso, true)
            } else if cancelled {
                (String::new(), String::new(), false)
            } else {
                return Err(format!(
                    "Google Calendar event '{google_event_id}' has empty start date/dateTime"
                ));
            }
        }
        (None, _) if cancelled => (String::new(), String::new(), false),
        (None, _) => {
            return Err(format!(
                "Google Calendar event '{google_event_id}' is missing start timestamp"
            ));
        }
    };

    let title = non_empty(&dto.summary)
        .unwrap_or("(Bez tytułu)")
        .to_string();

    Ok(MappedCalendarEvent {
        source: GOOGLE_CALENDAR_SOURCE.to_string(),
        google_event_id: google_event_id.to_string(),
        etag: non_empty(&dto.etag).map(ToString::to_string),
        title,
        description: dto.description.clone().unwrap_or_default(),
        start_iso,
        end_iso,
        all_day,
        location: dto.location.clone().unwrap_or_default(),
        cancelled,
    })
}

/// Strategy used when both Noven and Google Calendar modified the same event since last sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ConflictResolutionStrategy {
    #[default]
    LastWriteWins,
    PreferLocal,
    PreferGoogle,
}

/// Side chosen to win a bidirectional sync conflict.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncWinner {
    Local,
    Google,
}

/// Resolves a sync conflict using RFC 3339 timestamps; ties and unparseable values favor local edits.
pub fn resolve_sync_conflict(
    strategy: ConflictResolutionStrategy,
    local_updated_at: &str,
    google_updated_at: &str,
) -> SyncWinner {
    match strategy {
        ConflictResolutionStrategy::PreferLocal => SyncWinner::Local,
        ConflictResolutionStrategy::PreferGoogle => SyncWinner::Google,
        ConflictResolutionStrategy::LastWriteWins => {
            let local_ts = DateTime::parse_from_rfc3339(local_updated_at.trim()).ok();
            let google_ts = DateTime::parse_from_rfc3339(google_updated_at.trim()).ok();
            match (local_ts, google_ts) {
                (Some(local), Some(google)) => {
                    if google > local {
                        SyncWinner::Google
                    } else {
                        SyncWinner::Local
                    }
                }
                (None, Some(_)) => SyncWinner::Google,
                (Some(_), None) | (None, None) => SyncWinner::Local,
            }
        }
    }
}

/// Cursor persisted between incremental Google Calendar `events.list` sync runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GoogleSyncCursor {
    pub calendar_id: String,
    pub sync_token: Option<String>,
    pub last_synced_at: Option<String>,
}

impl GoogleSyncCursor {
    pub fn new(calendar_id: impl Into<String>) -> Self {
        Self {
            calendar_id: calendar_id.into(),
            sync_token: None,
            last_synced_at: None,
        }
    }

    pub fn advance(&mut self, next_sync_token: Option<String>, synced_at_iso: String) {
        self.sync_token = next_sync_token;
        self.last_synced_at = Some(synced_at_iso);
    }

    pub fn reset(&mut self) {
        self.sync_token = None;
    }

    pub fn is_incremental(&self) -> bool {
        self.sync_token
            .as_deref()
            .map(|t| !t.trim().is_empty())
            .unwrap_or(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_config() -> GoogleOAuthConfig {
        GoogleOAuthConfig {
            client_id: "1234567890-example.apps.googleusercontent.com".to_string(),
            loopback_port: 48921,
            scopes: vec![DEFAULT_GOOGLE_CALENDAR_SCOPE.to_string()],
        }
    }

    #[test]
    fn pkce_matches_rfc_7636_appendix_b_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected_challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_challenge(verifier), expected_challenge);
    }

    #[test]
    fn generated_pkce_pair_is_valid_and_unique() {
        let a = generate_pkce_pair();
        let b = generate_pkce_pair();
        assert_eq!(a.code_challenge_method, "S256");
        assert!(a.code_verifier.len() >= 43 && a.code_verifier.len() <= 128);
        assert_eq!(compute_pkce_challenge(&a.code_verifier), a.code_challenge);
        assert_ne!(a.code_verifier, b.code_verifier);
    }

    #[test]
    fn builds_oauth_auth_url_with_loopback_and_pkce() {
        let cfg = sample_config();
        let url = build_oauth_auth_url(
            &cfg,
            "csrf-state-123",
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        )
        .expect("url should build");

        assert!(url.starts_with("https://accounts.google.com/o/oauth2/v2/auth?"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A48921%2Fcallback"));
        assert!(url.contains("code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("response_type=code"));
        assert!(url.contains("state=csrf-state-123"));
        assert!(url.contains("access_type=offline"));
    }

    #[test]
    fn config_rejects_secret_in_client_id_and_zero_port() {
        let mut cfg = sample_config();
        cfg.client_id = "GOCSPX-fake-secret-value".to_string();
        assert!(cfg.validate().is_err());

        let mut cfg2 = sample_config();
        cfg2.loopback_port = 0;
        assert!(cfg2.validate().is_err());
    }

    #[test]
    fn callback_query_validates_csrf_state_and_extracts_code_or_error() {
        let ok = parse_oauth_callback_query(
            "?state=abc123&code=4%2F0AX4XfWh_test&scope=https%3A%2F%2Fwww.googleapis.com%2Fauth%2Fcalendar.readonly",
            "abc123",
        );
        assert_eq!(ok.unwrap(), "4/0AX4XfWh_test");

        let mismatch = parse_oauth_callback_query("state=wrong&code=abc", "abc123");
        assert!(mismatch.unwrap_err().contains("CSRF state mismatch"));

        let missing_state = parse_oauth_callback_query("code=abc", "abc123");
        assert!(missing_state.unwrap_err().contains("Missing CSRF state"));

        let oauth_err = parse_oauth_callback_query(
            "state=abc123&error=access_denied&error_description=User+cancelled",
            "abc123",
        );
        assert_eq!(oauth_err.unwrap_err(), "OAuth error: access_denied (User cancelled)");
    }

    #[test]
    fn maps_timed_all_day_and_cancelled_google_events() {
        let timed = map_google_event_to_noven(&GoogleCalendarEventDto {
            id: "evt_timed".to_string(),
            etag: Some("\"etag-1\"".to_string()),
            status: Some("confirmed".to_string()),
            summary: Some("Sprint Review".to_string()),
            description: Some("Demo".to_string()),
            location: Some("Meet".to_string()),
            start: Some(GoogleDateTimeDto {
                date_time: Some("2026-12-26T10:00:00+01:00".to_string()),
                date: None,
                time_zone: Some("Europe/Warsaw".to_string()),
            }),
            end: Some(GoogleDateTimeDto {
                date_time: Some("2026-12-26T11:00:00+01:00".to_string()),
                date: None,
                time_zone: Some("Europe/Warsaw".to_string()),
            }),
            updated: None,
        })
        .expect("timed event should map");
        assert_eq!(timed.source, "google_calendar");
        assert!(!timed.all_day);
        assert!(!timed.cancelled);
        assert_eq!(timed.start_iso, "2026-12-26T10:00:00+01:00");
        assert_eq!(timed.end_iso, "2026-12-26T11:00:00+01:00");

        let all_day = map_google_event_to_noven(&GoogleCalendarEventDto {
            id: "evt_all_day".to_string(),
            etag: None,
            status: Some("confirmed".to_string()),
            summary: None,
            description: None,
            location: None,
            start: Some(GoogleDateTimeDto {
                date_time: None,
                date: Some("2026-12-27".to_string()),
                time_zone: None,
            }),
            end: Some(GoogleDateTimeDto {
                date_time: None,
                date: Some("2026-12-28".to_string()),
                time_zone: None,
            }),
            updated: None,
        })
        .expect("all-day event should map");
        assert!(all_day.all_day);
        assert_eq!(all_day.title, "(Bez tytułu)");
        assert_eq!(all_day.start_iso, "2026-12-27");
        assert_eq!(all_day.end_iso, "2026-12-28");

        let cancelled = map_google_event_to_noven(&GoogleCalendarEventDto {
            id: "evt_cancelled".to_string(),
            etag: Some("\"etag-2\"".to_string()),
            status: Some("cancelled".to_string()),
            summary: None,
            description: None,
            location: None,
            start: None,
            end: None,
            updated: None,
        })
        .expect("cancelled tombstone should map");
        assert!(cancelled.cancelled);
        assert_eq!(cancelled.google_event_id, "evt_cancelled");
    }

    #[test]
    fn resolves_sync_conflicts_across_all_strategies() {
        let earlier = "2026-12-25T10:00:00Z";
        let later_with_offset = "2026-12-25T12:30:00+01:00"; // 11:30Z

        assert_eq!(
            resolve_sync_conflict(ConflictResolutionStrategy::LastWriteWins, earlier, later_with_offset),
            SyncWinner::Google
        );
        assert_eq!(
            resolve_sync_conflict(ConflictResolutionStrategy::LastWriteWins, later_with_offset, earlier),
            SyncWinner::Local
        );
        assert_eq!(
            resolve_sync_conflict(ConflictResolutionStrategy::LastWriteWins, earlier, earlier),
            SyncWinner::Local
        );
        assert_eq!(
            resolve_sync_conflict(ConflictResolutionStrategy::PreferLocal, earlier, later_with_offset),
            SyncWinner::Local
        );
        assert_eq!(
            resolve_sync_conflict(ConflictResolutionStrategy::PreferGoogle, later_with_offset, earlier),
            SyncWinner::Google
        );
    }

    #[test]
    fn sync_cursor_tracks_incremental_and_reset_state() {
        let mut cursor = GoogleSyncCursor::new("primary");
        assert!(!cursor.is_incremental());

        cursor.advance(Some("tok_123".to_string()), "2026-12-25T20:00:00Z".to_string());
        assert!(cursor.is_incremental());

        cursor.reset();
        assert!(!cursor.is_incremental());
        assert_eq!(cursor.last_synced_at.as_deref(), Some("2026-12-25T20:00:00Z"));
    }
}
