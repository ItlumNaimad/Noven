pub mod auth;
pub mod client;
pub mod graphql_client;
pub mod sync;

#[cfg(test)]
mod tests {
    use super::auth::resolve_token;
    use crate::settings::{AppSettings, IntegrationsSettings};

    #[test]
    fn integrations_settings_default_enables_cli_fallback() {
        let parsed: IntegrationsSettings = serde_json::from_str("{}").expect("empty JSON should parse");
        assert_eq!(parsed.github_pat, None);
        assert!(!parsed.github_disable_cli);

        let camel: IntegrationsSettings = serde_json::from_str(
            r#"{"githubPat":"ghp_abc","githubDisableCli":true}"#,
        )
        .expect("camelCase aliases should parse");
        assert_eq!(camel.github_pat.as_deref(), Some("ghp_abc"));
        assert!(camel.github_disable_cli);
    }

    #[test]
    fn resolve_token_prefers_pat_over_cli_flag() {
        let mut settings = AppSettings::default();
        settings.integrations.github_pat = Some("  ghp_custom_token_123  ".to_string());
        settings.integrations.github_disable_cli = true;

        let (token, method) = resolve_token(&settings).expect("PAT should resolve");
        assert_eq!(token, "ghp_custom_token_123");
        assert_eq!(method, "pat");
    }

    #[test]
    fn resolve_token_skips_cli_when_disabled_and_no_pat() {
        let mut settings = AppSettings::default();
        settings.integrations.github_pat = Some("   ".to_string());
        settings.integrations.github_disable_cli = true;

        let err = resolve_token(&settings).expect_err("CLI fallback should stay disabled");
        assert!(err.contains("wyłączone"));
    }
}
