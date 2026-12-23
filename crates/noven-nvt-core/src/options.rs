#[derive(Debug, Default, Clone, PartialEq)]
pub struct CalloutOptions {
    pub label: Option<String>,
    pub border: Option<String>,
    pub bg: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub padding: Option<String>,
    pub id: Option<String>,
    pub badge: Option<String>,
    pub collapsed: Option<bool>,
    pub collapsible: Option<bool>,
    pub status: Option<String>,
    pub owner: Option<String>,
    pub action: Option<String>,
    pub date: Option<String>,
}

pub fn parse_callout_options(input: &str) -> CalloutOptions {
    let mut opts = CalloutOptions::default();
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return opts;
    }

    // Jeśli nie ma '=', a nie jest pusty i nie ma przecinków, to cały input to etykieta / label
    if !trimmed.contains('=') && !trimmed.contains(',') {
        let clean = trimmed.trim_matches('"').trim_matches('\'').trim().to_string();
        if !clean.is_empty() {
            opts.label = Some(clean);
        }
        return opts;
    }

    // Parsowanie par klucz=wartość z poszanowaniem cudzysłowów
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut quote_char = '"';

    for c in trimmed.chars() {
        if (c == '"' || c == '\'') && (!in_quotes || c == quote_char) {
            in_quotes = !in_quotes;
            quote_char = c;
            current.push(c);
        } else if c == ',' && !in_quotes {
            parts.push(current.trim().to_string());
            current.clear();
        } else {
            current.push(c);
        }
    }
    if !current.trim().is_empty() {
        parts.push(current.trim().to_string());
    }

    for part in parts {
        if let Some((k, v)) = part.split_once('=') {
            let key = k.trim().to_lowercase();
            let val = v.trim().trim_matches('"').trim_matches('\'').trim().to_string();
            match key.as_str() {
                "label" | "title" | "marker" | "name" => opts.label = Some(val),
                "border" | "border_color" | "border-color" => opts.border = Some(val),
                "bg" | "background" | "bg_color" | "bgcolor" | "background-color" => opts.bg = Some(val),
                "icon" => opts.icon = Some(val),
                "color" | "text_color" | "text-color" => opts.color = Some(val),
                "padding" => opts.padding = Some(val),
                "id" => opts.id = Some(val),
                "badge" | "phases" | "fazy" | "tag" | "sub" | "subtitle" => opts.badge = Some(val),
                "collapsed" => opts.collapsed = Some(val.to_lowercase() != "false"),
                "collapsible" | "collapse" | "details" => opts.collapsible = Some(val.to_lowercase() != "false"),
                "open" => {
                    opts.collapsible = Some(true);
                    opts.collapsed = Some(val.to_lowercase() == "false");
                }
                "status" | "state" => opts.status = Some(val),
                "owner" | "author" | "lead" => opts.owner = Some(val),
                "action" | "apply" => opts.action = Some(val),
                "date" | "decided_at" => opts.date = Some(val),
                _ => {}
            }
        } else {
            let val = part.trim_matches('"').trim_matches('\'').trim().to_string();
            if opts.label.is_none() && !val.is_empty() {
                opts.label = Some(val);
            }
        }
    }

    opts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_callout_options_full() {
        let opts = parse_callout_options(r#"label="Architektura Noven", border=#6366f1, bg=#1e1b4b, icon="⚡""#);
        assert_eq!(opts.label.as_deref(), Some("Architektura Noven"));
        assert_eq!(opts.border.as_deref(), Some("#6366f1"));
        assert_eq!(opts.bg.as_deref(), Some("#1e1b4b"));
        assert_eq!(opts.icon.as_deref(), Some("⚡"));
    }

    #[test]
    fn test_parse_callout_options_plain_label() {
        let opts = parse_callout_options("Decyzja Projektowa");
        assert_eq!(opts.label.as_deref(), Some("Decyzja Projektowa"));
        assert_eq!(opts.border, None);
    }

    #[test]
    fn test_parse_callout_options_with_marker_and_padding() {
        let opts = parse_callout_options("marker=\"TODO\", border=#f59e0b, color=#92400e, padding=16");
        assert_eq!(opts.label.as_deref(), Some("TODO"));
        assert_eq!(opts.border.as_deref(), Some("#f59e0b"));
        assert_eq!(opts.color.as_deref(), Some("#92400e"));
        assert_eq!(opts.padding.as_deref(), Some("16"));
    }

    #[test]
    fn test_parse_decision_and_proposal_options() {
        let decision = parse_callout_options(r#"label="ADR-007", status=accepted, owner="Damian", date=2026-12-23"#);
        assert_eq!(decision.label.as_deref(), Some("ADR-007"));
        assert_eq!(decision.status.as_deref(), Some("accepted"));
        assert_eq!(decision.owner.as_deref(), Some("Damian"));
        assert_eq!(decision.date.as_deref(), Some("2026-12-23"));

        let proposal = parse_callout_options(r#"action=create_tasks, label="Plan sprintu""#);
        assert_eq!(proposal.action.as_deref(), Some("create_tasks"));
        assert_eq!(proposal.label.as_deref(), Some("Plan sprintu"));
    }
}
