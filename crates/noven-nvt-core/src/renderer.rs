use super::ast::AstNode;
use super::live_data::{CalendarEventData, NvtLiveDataProvider, TaskListQuery, TaskWidgetOptions};
use std::collections::HashMap;

#[derive(Default)]
struct RenderCtx {
    svg_uid_counter: usize,
}

impl RenderCtx {
    fn next_svg_uid(&mut self) -> usize {
        let id = self.svg_uid_counter;
        self.svg_uid_counter += 1;
        id
    }
}

pub struct Renderer;

impl Renderer {
    pub fn render(node: &AstNode) -> String {
        Self::render_with_provider(node, None, None)
    }

    pub fn render_with_provider(
        node: &AstNode,
        provider: Option<&dyn NvtLiveDataProvider>,
        project_id: Option<&str>,
    ) -> String {
        let mut ctx = RenderCtx::default();
        Self::render_node(node, provider, project_id, &mut ctx)
    }

    fn render_node(
        node: &AstNode,
        provider: Option<&dyn NvtLiveDataProvider>,
        project_id: Option<&str>,
        ctx: &mut RenderCtx,
    ) -> String {
        match node {
            AstNode::Document(nodes) => {
                nodes.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<Vec<String>>().join("\n")
            }
            AstNode::Heading { level, slug, custom_id: _, content } => {
                let inner_html = content.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                format!("<h{level} id=\"heading-{slug}\" class=\"nvt-heading\">{inner_html}</h{level}>")
            }
            AstNode::Paragraph(inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                format!("<p>{inner_html}</p>")
            }
            AstNode::List(items) => {
                let items_html = items.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<Vec<String>>().join("\n");
                format!("<ul class=\"nvt-list\">\n{items_html}\n</ul>")
            }
            AstNode::ListItem(inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                format!("<li>{inner_html}</li>")
            }
            AstNode::EnumList(items) => {
                let items_html = items.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<Vec<String>>().join("\n");
                format!("<ol class=\"nvt-enum-list\">\n{items_html}\n</ol>")
            }
            AstNode::EnumItem(num, inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                format!("<li value=\"{num}\">{inner_html}</li>")
            }
            AstNode::Checkbox { indent, state, content, task_id, is_live_task } => {
                let inner_html = content.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                let state_clean = state.trim();
                let is_checked = state_clean == "x";
                let is_cancelled = state_clean == "/";
                let is_in_progress = state_clean == "~";

                let checked_attr = if is_checked { "checked" } else { "" };
                let mut classes = vec!["nvt-checkbox"];
                if is_cancelled {
                    classes.push("is-cancelled");
                }
                if is_in_progress {
                    classes.push("is-in-progress");
                }
                if *is_live_task {
                    classes.push("is-live-task");
                }

                let task_attr = if let Some(id) = task_id {
                    format!("data-task-id=\"{id}\"")
                } else {
                    String::new()
                };

                let live_badge = if *is_live_task {
                    if let Some(id) = task_id {
                        let short = match id.char_indices().nth(4) {
                            Some((idx, _)) => &id[..idx],
                            None => id.as_str(),
                        };
                        format!("<span class=\"nvt-task-badge\" title=\"Zadanie #{id}\">#{short}</span>")
                    } else {
                        "<span class=\"nvt-task-badge\">Kanban</span>".to_string()
                    }
                } else {
                    String::new()
                };

                let indent_style = if *indent > 0 {
                    format!(" style=\"margin-left: {}px;\"", indent * 24)
                } else {
                    String::new()
                };

                let class_str = classes.join(" ");
                format!(
                    "<div class=\"{class_str}\"{indent_style} {task_attr} data-state=\"{state_clean}\">\
                        <input type=\"checkbox\" {checked_attr} class=\"nvt-checkbox-input\" />\
                        <span class=\"nvt-checkbox-label\">{inner_html}</span>\
                        {live_badge}\
                    </div>"
                )
            }
            AstNode::HorizontalRule(params) => {
                format!("<hr class=\"nvt-hr\" data-params=\"{params}\" />")
            }
            AstNode::VerticalRule(params) => {
                let mut height = "1.2em".to_string();
                let mut color = "var(--border)".to_string();
                let mut margin = "0 8px".to_string();
                let mut width = "2px".to_string();

                if !params.trim().is_empty() {
                    for part in params.split(',') {
                        if let Some((k, v)) = part.trim().split_once('=') {
                            let key = k.trim().to_lowercase();
                            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                            match key.as_str() {
                                "height" | "h" => {
                                    height = if val.chars().all(|c| c.is_ascii_digit()) {
                                        format!("{val}px")
                                    } else {
                                        val
                                    }
                                }
                                "color" | "c" => color = resolve_nvt_color(&val),
                                "margin" | "m" => margin = val,
                                "width" | "w" => {
                                    width = if val.chars().all(|c| c.is_ascii_digit()) {
                                        format!("{val}px")
                                    } else {
                                        val
                                    }
                                }
                                _ => {}
                            }
                        } else {
                            let val = part.trim().trim_matches('"').trim_matches('\'');
                            if !val.is_empty() {
                                color = resolve_nvt_color(val);
                            }
                        }
                    }
                }

                format!(
                    "<span class=\"nvt-vline-wrapper\" data-nvt-height=\"{height}\" style=\"display: inline-flex; align-items: stretch; margin: {margin}; height: {height}; vertical-align: middle;\">\
                        <span class=\"nvt-vline\" data-nvt-bg=\"{color}\" style=\"display: inline-block; width: {width}; height: 100%; background-color: {color}; border-radius: 1px;\"></span>\
                    </span>"
                )
            }
            AstNode::CodeBlock(lang, code) => {
                let lang_clean = lang.trim();
                if lang_clean.eq_ignore_ascii_case("mermaid") {
                    return format!(
                        "<div class=\"nvt-mermaid-container\"><div class=\"nvt-mermaid-header\"><span class=\"nvt-mermaid-badge\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"vertical-align: middle; margin-right: 4px;\"><polygon points=\"12 2 2 7 12 12 22 7 12 2\"/><polyline points=\"2 17 12 22 22 17\"/><polyline points=\"2 12 12 17 22 12\"/></svg>Diagram Mermaid</span></div><pre class=\"mermaid nvt-mermaid-code\">{}</pre></div>",
                        html_escape(code)
                    );
                }
                format!(
                    "<div class=\"nvt-code-block\"><div class=\"nvt-code-header\"><span>{lang_clean}</span></div><pre><code class=\"language-{lang_clean}\">{}</code></pre></div>",
                    html_escape(code)
                )
            }
            AstNode::MermaidBlock(code) => {
                format!(
                    "<div class=\"nvt-mermaid-container\"><div class=\"nvt-mermaid-header\"><span class=\"nvt-mermaid-badge\"><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"vertical-align: middle; margin-right: 4px;\"><polygon points=\"12 2 2 7 12 12 22 7 12 2\"/><polyline points=\"2 17 12 22 22 17\"/><polyline points=\"2 12 12 17 22 12\"/></svg>Diagram Mermaid</span></div><pre class=\"mermaid nvt-mermaid-code\">{}</pre></div>",
                    html_escape(code)
                )
            }
            AstNode::TextAlign { align, content } => {
                let align_clean = align.to_lowercase();
                let align_class = match align_clean.as_str() {
                    "right" => "nvt-align-right",
                    "center" => "nvt-align-center",
                    "justify" | "fill" => "nvt-align-justify",
                    _ => "nvt-align-left",
                };
                let css_align = match align_clean.as_str() {
                    "right" => "right",
                    "center" => "center",
                    "justify" | "fill" => "justify",
                    _ => "left",
                };
                let mut inner = String::new();
                for child in content {
                    inner.push_str(&Self::render_node(child, provider, project_id, ctx));
                }
                format!("<div class=\"nvt-align {}\" style=\"text-align: {};\">{}</div>", align_class, css_align, inner)
            }
            AstNode::RawBlock(content) => {
                format!("<div class=\"nvt-raw-block\"><pre>{}</pre></div>", html_escape(content))
            }
            AstNode::ModuleHeader(raw) => {
                let mut chips_html = String::new();
                let clean = raw.trim();
                let inner = if clean.starts_with("module{") && clean.ends_with('}') {
                    &clean[7..clean.len() - 1]
                } else {
                    clean
                };

                let parts: Vec<&str> = inner.split('|').collect();
                for part in parts {
                    let p = part.trim();
                    if p.is_empty() {
                        continue;
                    }

                    let (key, val) = if let Some((k, v)) = p.split_once(':') {
                        (k.trim(), v.trim().trim_matches('"').trim_matches('\'').trim())
                    } else if let Some((k, v)) = p.split_once('=') {
                        (k.trim(), v.trim().trim_matches('"').trim_matches('\'').trim())
                    } else {
                        ("", p.trim_matches('"').trim_matches('\'').trim())
                    };

                    let k_lower = key.to_lowercase();
                    let (icon, label_text, chip_class) = match k_lower.as_str() {
                        "module" | "mod" | "package" | "pkg" => (Self::render_icon_svg("package"), "MODUŁ", "nvt-module-chip-primary"),
                        "spec" | "version" | "ver" => (Self::render_icon_svg("zap"), "SPEC", "nvt-module-chip-spec"),
                        "status" | "state" => ("●".to_string(), "STATUS", "nvt-module-chip-status"),
                        "target" | "arch" => (Self::render_icon_svg("monitor"), "ARCH", "nvt-module-chip-arch"),
                        "author" | "owner" | "lead" => (Self::render_icon_svg("user"), "AUTOR", "nvt-module-chip-author"),
                        _ if key.is_empty() => (Self::render_icon_svg("tag"), "INFO", "nvt-module-chip-default"),
                        _ => (Self::render_icon_svg("tag"), key, "nvt-module-chip-default"),
                    };

                    chips_html.push_str(&format!(
                        "<div class=\"nvt-module-chip {chip_class}\">\
                            <span class=\"nvt-chip-icon\">{icon}</span>\
                            <span class=\"nvt-chip-label\">{label_text}</span>\
                            <span class=\"nvt-chip-val\">{val}</span>\
                        </div>"
                    ));
                }

                format!(
                    "<div class=\"nvt-module-header\">\
                        <div class=\"nvt-module-header-glow\"></div>\
                        <div class=\"nvt-module-chips\">{chips_html}</div>\
                    </div>\n"
                )
            }
            AstNode::Table { options, rows } => {
                let mut html = format!("<div class=\"nvt-table-wrapper\"><table class=\"nvt-table\" data-options=\"{options}\">\n");
                for row in rows {
                    html.push_str("  <tr>\n");
                    for cell in row {
                        if cell.is_continuation {
                            continue;
                        }

                        let tag = if cell.is_header { "th" } else { "td" };
                        let mut span_attrs = String::new();
                        if cell.colspan > 1 {
                            span_attrs.push_str(&format!(" colspan=\"{}\"", cell.colspan));
                        }
                        if cell.rowspan > 1 {
                            span_attrs.push_str(&format!(" rowspan=\"{}\"", cell.rowspan));
                        }

                        let cell_html = cell.content.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();
                        html.push_str(&format!("    <{tag}{span_attrs}>{cell_html}</{tag}>\n"));
                    }
                    html.push_str("  </tr>\n");
                }
                html.push_str("</table></div>");
                html
            }
            AstNode::Callout { kind, title, options, content } => {
                let callout_opts = super::options::parse_callout_options(options);

                if kind == "decision" {
                    let raw_status = callout_opts
                        .status
                        .as_deref()
                        .unwrap_or("proposed")
                        .trim()
                        .to_ascii_lowercase();
                    let (status_key, status_label) = match raw_status.as_str() {
                        "accepted" | "approved" => ("accepted", "Zaakceptowano"),
                        "rejected" | "declined" => ("rejected", "Odrzucono"),
                        _ => ("proposed", "Zaproponowano"),
                    };
                    let eff_title = if !title.is_empty() {
                        title.clone()
                    } else if let Some(ref l) = callout_opts.label {
                        l.clone()
                    } else {
                        "Decyzja (ADR)".to_string()
                    };
                    let owner_html = callout_opts
                        .owner
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|o| format!("<span class=\"nvt-decision-meta\">Owner: {}</span>", html_escape(o)))
                        .unwrap_or_default();
                    let date_html = callout_opts
                        .date
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|d| format!("<span class=\"nvt-decision-meta\">{}</span>", html_escape(d)))
                        .unwrap_or_default();
                    let id_attr = callout_opts
                        .id
                        .as_deref()
                        .map(|id| format!(" id=\"{}\"", html_escape(id)))
                        .unwrap_or_default();
                    let body_html = content
                        .iter()
                        .map(|n| Self::render_node(n, provider, project_id, ctx))
                        .collect::<String>();

                    return format!(
                        "<div class=\"nvt-callout nvt-callout-decision nvt-decision-card nvt-decision-status--{status_key}\" data-decision-status=\"{status_key}\"{id_attr}>\
                            <div class=\"nvt-callout-header nvt-decision-header\">\
                                <div class=\"nvt-callout-header-left\">\
                                    <span class=\"nvt-callout-icon\">{}</span>\
                                    <span class=\"nvt-callout-title\">{}</span>\
                                </div>\
                                <div class=\"nvt-decision-meta-group\">\
                                    {owner_html}\
                                    {date_html}\
                                    <span class=\"nvt-decision-status-pill nvt-decision-status--{status_key}\">{status_label}</span>\
                                </div>\
                            </div>\
                            <div class=\"nvt-callout-body\">{body_html}</div>\
                        </div>",
                        Self::render_icon_svg("pin"),
                        html_escape(&eff_title),
                    );
                }

                if kind == "proposal" {
                    let action_key = callout_opts
                        .action
                        .as_deref()
                        .unwrap_or("create_tasks")
                        .trim()
                        .to_ascii_lowercase();
                    let eff_title = if !title.is_empty() {
                        title.clone()
                    } else if let Some(ref l) = callout_opts.label {
                        l.clone()
                    } else {
                        "Propozycja".to_string()
                    };
                    let owner_html = callout_opts
                        .owner
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|o| format!("<span class=\"nvt-decision-meta\">{}</span>", html_escape(o)))
                        .unwrap_or_default();
                    let id_attr = callout_opts
                        .id
                        .as_deref()
                        .map(|id| format!(" id=\"{}\"", html_escape(id)))
                        .unwrap_or_default();
                    let body_html = content
                        .iter()
                        .map(|n| Self::render_node(n, provider, project_id, ctx))
                        .collect::<String>();
                    let extracted_tasks = extract_proposal_task_titles(content);
                    let tasks_json = serde_json::to_string(&extracted_tasks).unwrap_or_else(|_| "[]".to_string());
                    let escaped_tasks = html_escape(&tasks_json);
                    let action_btn_html = if action_key == "create_tasks" {
                        let count_label = if extracted_tasks.is_empty() {
                            "Zastosuj propozycję".to_string()
                        } else {
                            format!("Zastosuj propozycję ({})", extracted_tasks.len())
                        };
                        format!(
                            "<button type=\"button\" class=\"nvt-proposal-apply-btn\" data-nvt-action=\"apply-proposal\" data-proposal-action=\"create_tasks\" data-proposal-tasks=\"{escaped_tasks}\">{count_label}</button>"
                        )
                    } else {
                        String::new()
                    };

                    return format!(
                        "<div class=\"nvt-callout nvt-callout-proposal nvt-proposal-card\" data-proposal-action=\"{}\"{id_attr}>\
                            <div class=\"nvt-callout-header nvt-proposal-header\">\
                                <div class=\"nvt-callout-header-left\">\
                                    <span class=\"nvt-callout-icon\">{}</span>\
                                    <span class=\"nvt-callout-title\">{}</span>\
                                    {owner_html}\
                                </div>\
                                {action_btn_html}\
                            </div>\
                            <div class=\"nvt-callout-body\">{body_html}</div>\
                        </div>",
                        html_escape(&action_key),
                        Self::render_icon_svg("sparkles"),
                        html_escape(&eff_title),
                    );
                }

                let is_trace = kind == "trace";
                let is_collapsible = is_trace
                    || kind == "details"
                    || kind == "collapse"
                    || callout_opts.collapsible == Some(true)
                    || callout_opts.collapsed.is_some();

                let effective_title = if !title.is_empty() {
                    title.clone()
                } else if let Some(ref l) = callout_opts.label {
                    l.clone()
                } else if is_trace {
                    "Wielo-spektralny ślad myślenia (AST Trace)".to_string()
                } else {
                    String::new()
                };

                let effective_badge = callout_opts.badge.clone().or_else(|| {
                    if is_trace {
                        Some("4 fazy".to_string())
                    } else {
                        None
                    }
                });

                let icon = if let Some(ref ic) = callout_opts.icon {
                    if ic == "none" || ic.is_empty() {
                        String::new()
                    } else {
                        ic.clone()
                    }
                } else {
                    match kind.as_str() {
                        "note" => "info".to_string(),
                        "warn" => "warn".to_string(),
                        "error" => "error".to_string(),
                        "tip" => "tip".to_string(),
                        "box" => "package".to_string(),
                        "trace" => "sparkles".to_string(),
                        "details" | "collapse" => "info".to_string(),
                        _ => "pin".to_string(),
                    }
                };

                let mut container_styles = Vec::new();
                let mut header_styles = Vec::new();

                if let Some(ref border) = callout_opts.border {
                    let border_resolved = resolve_nvt_color(border);
                    let border_val = if border_resolved.starts_with('#') || border_resolved.starts_with("rgb") || border_resolved.starts_with("hsl") || !border_resolved.contains(' ') {
                        format!("1px solid {border_resolved}")
                    } else {
                        border_resolved.clone()
                    };
                    container_styles.push(format!("border: {border_val}"));
                    header_styles.push(format!("border-bottom: {border_val}"));
                    header_styles.push(format!("color: {border_resolved}"));
                }

                if let Some(ref bg) = callout_opts.bg {
                    container_styles.push(format!("background-color: {}", resolve_nvt_color(bg)));
                }

                if let Some(ref color) = callout_opts.color {
                    let col = resolve_nvt_color(color);
                    container_styles.push(format!("color: {col}"));
                    header_styles.push(format!("color: {col}"));
                }

                if let Some(ref pad) = callout_opts.padding {
                    let pad_val = if pad.chars().all(|c| c.is_ascii_digit()) {
                        format!("{pad}px")
                    } else {
                        pad.clone()
                    };
                    container_styles.push(format!("padding: {pad_val}"));
                }

                let style_attr = if !container_styles.is_empty() {
                    format!(" style=\"{}\"", container_styles.join("; "))
                } else {
                    String::new()
                };

                let header_style_attr = if !header_styles.is_empty() {
                    format!(" style=\"{}\"", header_styles.join("; "))
                } else {
                    String::new()
                };

                let id_attr = if let Some(ref id) = callout_opts.id {
                    format!(" id=\"{id}\"")
                } else {
                    String::new()
                };

                let icon_html = if !icon.is_empty() {
                    let rendered_icon = Self::render_icon_svg(&icon);
                    format!("<span class=\"nvt-callout-icon\">{rendered_icon}</span>")
                } else {
                    String::new()
                };

                let badge_html = if let Some(ref badge) = effective_badge {
                    format!("<span class=\"nvt-callout-badge\">{badge}</span>")
                } else {
                    String::new()
                };

                let header_html = if !effective_title.is_empty() || !icon.is_empty() {
                    if is_collapsible {
                        format!(
                            "<summary class=\"nvt-callout-header nvt-collapsible-summary\"{header_style_attr}>\
                                <div class=\"nvt-callout-header-left nvt-collapsible-header-left\">\
                                    {icon_html}\
                                    <span class=\"nvt-callout-title\">{effective_title}</span>\
                                    {badge_html}\
                                </div>\
                                <span class=\"nvt-collapsible-chevron\">\
                                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m6 9 6 6 6-6\"/></svg>\
                                </span>\
                            </summary>"
                        )
                    } else {
                        format!(
                            "<div class=\"nvt-callout-header\"{header_style_attr}>\
                                <div class=\"nvt-callout-header-left nvt-collapsible-header-left\">\
                                    {icon_html}\
                                    <span class=\"nvt-callout-title\">{effective_title}</span>\
                                    {badge_html}\
                                </div>\
                            </div>"
                        )
                    }
                } else {
                    String::new()
                };

                let body_style_attr = if let Some(ref color) = callout_opts.color {
                    format!(" style=\"color: {}\"", resolve_nvt_color(color))
                } else {
                    String::new()
                };

                let body_html = content.iter().map(|n| Self::render_node(n, provider, project_id, ctx)).collect::<String>();

                if is_collapsible {
                    let is_open = callout_opts.collapsed != Some(true);
                    let open_attr = if is_open { " open" } else { "" };
                    format!(
                        "<details class=\"nvt-callout nvt-callout-{kind} nvt-collapsible-box\"{open_attr}{id_attr}{style_attr}>\
                            {header_html}\
                            <div class=\"nvt-callout-body\"{body_style_attr}>{body_html}</div>\
                        </details>"
                    )
                } else {
                    format!(
                        "<div class=\"nvt-callout nvt-callout-{kind}\"{id_attr}{style_attr}>\
                            {header_html}\
                            <div class=\"nvt-callout-body\"{body_style_attr}>{body_html}</div>\
                        </div>"
                    )
                }
            }
            AstNode::LiveWidget { widget_type, params } => {
                render_widget_with_ctx(widget_type, params, provider, project_id, ctx)
            }
            AstNode::LiveEvent(raw) => {
                render_live_event(raw, provider)
            }
            AstNode::PointLink(raw) => {
                let (target_raw, display_raw) = if let Some((t, d)) = raw.split_once('|') {
                    (t.trim(), d.trim())
                } else {
                    (raw.trim(), raw.trim())
                };

                let (note_part, heading_part) = if let Some((n, h)) = target_raw.split_once('#') {
                    (n.trim(), h.trim())
                } else {
                    (target_raw, "")
                };

                let display = if display_raw.is_empty() {
                    if !note_part.is_empty() && !heading_part.is_empty() {
                        format!("{} > {}", note_part, heading_part)
                    } else if !note_part.is_empty() {
                        note_part.to_string()
                    } else {
                        heading_part.to_string()
                    }
                } else {
                    display_raw.to_string()
                };

                let heading_slug = if !heading_part.is_empty() {
                    generate_slug(heading_part)
                } else {
                    String::new()
                };

                let href = if !heading_slug.is_empty() {
                    format!("#heading-{}", heading_slug)
                } else {
                    format!("#note-{}", generate_slug(note_part))
                };

                let target_attr = html_escape(target_raw);
                let note_attr = html_escape(note_part);
                let heading_attr = html_escape(&heading_slug);
                let display_escaped = html_escape(&display);

                format!(
                    "<a class=\"nvt-point-link\" href=\"{href}\" data-target=\"{target_attr}\" data-note=\"{note_attr}\" data-heading=\"{heading_attr}\" title=\"Przejdź do: {target_attr}\">\
                        <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-link-icon\"><path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/></svg>\
                        <span class=\"nvt-link-text\">{display_escaped}</span>\
                    </a>"
                )
            }
            AstNode::Text(content) => {
                html_escape(content)
            }
            AstNode::LineBreak => {
                "<br />".to_string()
            }
            AstNode::Bold(nodes) => {
                format!("<strong>{}</strong>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::Italic(nodes) => {
                format!("<em>{}</em>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::Strikethrough(nodes) => {
                format!("<del>{}</del>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::Underline(nodes) => {
                format!("<u>{}</u>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::SizePlus(level, nodes) => {
                let size_class = format!("nvt-size-plus-{level}");
                format!("<span class=\"{size_class}\">{}</span>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::SizeMinus(level, nodes) => {
                let size_class = format!("nvt-size-minus-{level}");
                format!("<span class=\"{size_class}\">{}</span>", render_inlines_with_provider(nodes, provider, project_id, ctx))
            }
            AstNode::InlineCode(code) => {
                format!("<code>{}</code>", html_escape(code))
            }
            AstNode::ColoredText { color, content } => {
                let resolved = resolve_nvt_color(color);
                let color_class = resolve_nvt_color_class(color);
                format!(
                    "<span class=\"nvt-colored-text {color_class}\" data-nvt-color=\"{resolved}\" style=\"color: {resolved};\">{}</span>",
                    render_inlines_with_provider(content, provider, project_id, ctx)
                )
            }
            AstNode::FontBase(size) => {
                format!("<span class=\"nvt-font-base\" data-font-base=\"{size}\" style=\"display:none\" aria-hidden=\"true\"></span>")
            }
        }
    }

    pub fn render_icon_svg(name: &str) -> String {
        let trimmed = name.trim().to_lowercase();
        let svg_body = match trimmed.as_str() {
            "trace" | "cpu" => "<rect width=\"16\" height=\"16\" x=\"4\" y=\"4\" rx=\"2\"/><rect width=\"6\" height=\"6\" x=\"9\" y=\"9\" rx=\"1\"/><path d=\"M15 2v2\"/><path d=\"M15 20v2\"/><path d=\"M2 15h2\"/><path d=\"M2 9h2\"/><path d=\"M20 15h2\"/><path d=\"M20 9h2\"/><path d=\"M9 2v2\"/><path d=\"M9 20v2\"/>",
            "rocket" => "<path d=\"M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z\"/><path d=\"m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z\"/><path d=\"M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0\"/><path d=\"M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5\"/>",
            "gem" => "<path d=\"M6 3h12l4 6-10 13L2 9Z\"/><path d=\"M11 3 8 9l4 13 4-13-3-6\"/><path d=\"M2 9h20\"/>",
            "flame" => "<path d=\"M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z\"/>",
            "atom" => "<circle cx=\"12\" cy=\"12\" r=\"1\"/><path d=\"M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5Z\"/><path d=\"M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5Z\"/>",
            "triangle" => "<path d=\"M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z\"/>",
            "sparkles" => "<path d=\"m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z\"/><path d=\"M5 3v4\"/><path d=\"M19 17v4\"/><path d=\"M3 5h4\"/><path d=\"M17 19h4\"/>",
            "zap" => "<path d=\"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z\"/>",
            "lightbulb" | "tip" => "<path d=\"M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5\"/><path d=\"M9 18h6\"/><path d=\"M10 22h4\"/>",
            "target" => "<circle cx=\"12\" cy=\"12\" r=\"10\"/><circle cx=\"12\" cy=\"12\" r=\"6\"/><circle cx=\"12\" cy=\"12\" r=\"2\"/>",
            "wrench" => "<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z\"/>",
            "file-text" | "file" => "<path d=\"M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z\"/><path d=\"M14 2v4a2 2 0 0 0 2 2h4\"/><path d=\"M10 9H8\"/><path d=\"M16 13H8\"/><path d=\"M16 17H8\"/>",
            "lock" => "<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\"/><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"/>",
            "star" => "<polygon points=\"12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2\"/>",
            "shield" => "<path d=\"M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z\"/>",
            "check-circle" | "check" => "<path d=\"M22 11.08V12a10 10 0 1 1-5.93-9.14\"/><path d=\"m9 11 3 3L22 4\"/>",
            "alert-triangle" | "warn" => "<path d=\"m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z\"/><line x1=\"12\" y1=\"9\" x2=\"12\" y2=\"13\"/><line x1=\"12\" y1=\"17\" x2=\"12.01\" y2=\"17\"/>",
            "info" | "note" => "<circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 16v-4\"/><path d=\"M12 8h.01\"/>",
            "error" => "<polygon points=\"7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2\"/><line x1=\"15\" y1=\"9\" x2=\"9\" y2=\"15\"/><line x1=\"9\" y1=\"9\" x2=\"15\" y2=\"15\"/>",
            "terminal" => "<polyline points=\"4 17 10 11 4 5\"/><line x1=\"12\" y1=\"19\" x2=\"20\" y2=\"19\"/>",
            "users" => "<path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/><circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/><path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/>",
            "folder-kanban" | "folder" => "<path d=\"M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z\"/><path d=\"M8 10v4\"/><path d=\"M12 10v2\"/><path d=\"M16 10v6\"/>",
            "package" | "box" => "<path d=\"M16.5 9.4 7.55 4.24a1.78 1.78 0 0 0-2.5 1.55v8.42a1.78 1.78 0 0 0 .89 1.55l8.95 5.16a1.78 1.78 0 0 0 2.5-1.55V10.95a1.78 1.78 0 0 0-.89-1.55Z\"/><polyline points=\"3.29 7 12 12.01 20.71 7\"/><line x1=\"12\" y1=\"22.08\" x2=\"12\" y2=\"12\"/>",
            "monitor" => "<rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"/><line x1=\"8\" x2=\"16\" y1=\"21\" y2=\"21\"/><line x1=\"12\" x2=\"12\" y1=\"17\" y2=\"21\"/>",
            "user" => "<path d=\"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2\"/><circle cx=\"12\" cy=\"7\" r=\"4\"/>",
            "tag" => "<path d=\"M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z\"/><circle cx=\"7.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/>",
            "pin" => "<line x1=\"12\" y1=\"17\" x2=\"12\" y2=\"22\"/><path d=\"M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z\"/>",
            "calendar" => "<path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/>",
            "clock" => "<circle cx=\"12\" cy=\"12\" r=\"10\"/><polyline points=\"12 6 12 12 16 14\"/>",
            "list-todo" | "task_list" => "<rect x=\"3\" y=\"5\" width=\"6\" height=\"6\" rx=\"1\"/><path d=\"m3 17 2 2 4-4\"/><path d=\"M13 6h8\"/><path d=\"M13 12h8\"/><path d=\"M13 18h8\"/>",
            "kanban" | "columns-3" => "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M8 7v7\"/><path d=\"M12 7v4\"/><path d=\"M16 7v9\"/>",
            "bar-chart" => "<line x1=\"18\" y1=\"20\" x2=\"18\" y2=\"10\"/><line x1=\"12\" y1=\"20\" x2=\"12\" y2=\"4\"/><line x1=\"6\" y1=\"20\" x2=\"6\" y2=\"14\"/>",
            _ => return html_escape(name),
        };

        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"lucide-nvt-icon\" style=\"display:inline-block;vertical-align:middle;margin-right:4px;\">{}</svg>",
            svg_body
        )
    }
}

#[allow(dead_code)]
fn render_inlines(nodes: &[AstNode]) -> String {
    Renderer::render(nodes.iter().next().unwrap_or(&AstNode::Text(String::new())))
}

fn render_inlines_with_provider(
    nodes: &[AstNode],
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    ctx: &mut RenderCtx,
) -> String {
    nodes.iter().map(|n| Renderer::render_node(n, provider, project_id, ctx)).collect::<String>()
}

fn collect_plain_text(nodes: &[AstNode], out: &mut String) {
    for node in nodes {
        match node {
            AstNode::Text(t) => out.push_str(t),
            AstNode::InlineCode(c) => out.push_str(c),
            AstNode::Bold(ch)
            | AstNode::Italic(ch)
            | AstNode::Strikethrough(ch)
            | AstNode::Underline(ch)
            | AstNode::SizePlus(_, ch)
            | AstNode::SizeMinus(_, ch)
            | AstNode::ColoredText { content: ch, .. }
            | AstNode::TextAlign { content: ch, .. }
            | AstNode::Paragraph(ch) => collect_plain_text(ch, out),
            AstNode::LineBreak => out.push(' '),
            _ => {}
        }
    }
}

fn extract_proposal_task_titles(nodes: &[AstNode]) -> Vec<String> {
    let mut items = Vec::new();
    for node in nodes {
        match node {
            AstNode::List(children) | AstNode::EnumList(children) => {
                items.extend(extract_proposal_task_titles(children));
            }
            AstNode::ListItem(ch) | AstNode::EnumItem(_, ch) | AstNode::Checkbox { content: ch, .. } => {
                let mut text = String::new();
                collect_plain_text(ch, &mut text);
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    items.push(trimmed.to_string());
                }
            }
            _ => {}
        }
    }
    items
}

pub fn html_escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

pub fn safe_url(u: &str) -> String {
    let trimmed = u.trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("javascript:")
        || lower.starts_with("vbscript:")
        || lower.starts_with("data:text/html")
        || lower.starts_with("data:application/javascript")
    {
        "#".to_string()
    } else {
        html_escape(trimmed)
    }
}

fn generate_slug(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<&str>>()
        .join("-")
}

fn parse_widget_params(params: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for part in params.split(',') {
        if let Some((k, v)) = part.trim().split_once('=') {
            let key = k.trim().to_lowercase();
            let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
            map.insert(key, val);
        } else if !part.trim().is_empty() {
            map.insert(part.trim().to_lowercase(), "true".to_string());
        }
    }
    map
}

#[derive(Clone, Debug)]
pub struct ChartTheme {
    pub primary: String,
    pub secondary: String,
    pub accent: String,
    pub glow: String,
    pub grad_start: String,
    pub grad_mid: String,
    pub grad_end: String,
}

pub fn resolve_chart_theme(theme_name: Option<&str>, color_override: Option<&str>) -> ChartTheme {
    if let Some(color) = color_override {
        let trimmed = color.trim();
        if !trimmed.is_empty() {
            let col = trimmed.to_string();
            return ChartTheme {
                primary: col.clone(),
                secondary: col.clone(),
                accent: col.clone(),
                glow: col.clone(),
                grad_start: col.clone(),
                grad_mid: col.clone(),
                grad_end: col,
            };
        }
    }

    match theme_name.unwrap_or("indigo").trim().to_lowercase().as_str() {
        "emerald" | "green" => ChartTheme {
            primary: "#10b981".to_string(),
            secondary: "#34d399".to_string(),
            accent: "#6ee7b7".to_string(),
            glow: "rgba(16, 185, 129, 0.45)".to_string(),
            grad_start: "#a7f3d0".to_string(),
            grad_mid: "#34d399".to_string(),
            grad_end: "#059669".to_string(),
        },
        "amber" | "orange" | "yellow" => ChartTheme {
            primary: "#f59e0b".to_string(),
            secondary: "#fbbf24".to_string(),
            accent: "#fde68a".to_string(),
            glow: "rgba(245, 158, 11, 0.45)".to_string(),
            grad_start: "#fef3c7".to_string(),
            grad_mid: "#fbbf24".to_string(),
            grad_end: "#d97706".to_string(),
        },
        "rose" | "pink" | "red" => ChartTheme {
            primary: "#f43f5e".to_string(),
            secondary: "#fb7185".to_string(),
            accent: "#fda4af".to_string(),
            glow: "rgba(244, 63, 94, 0.45)".to_string(),
            grad_start: "#ffe4e6".to_string(),
            grad_mid: "#fb7185".to_string(),
            grad_end: "#e11d48".to_string(),
        },
        "cyan" | "blue" | "sky" => ChartTheme {
            primary: "#06b6d4".to_string(),
            secondary: "#38bdf8".to_string(),
            accent: "#7dd3fc".to_string(),
            glow: "rgba(6, 182, 212, 0.45)".to_string(),
            grad_start: "#cffafe".to_string(),
            grad_mid: "#38bdf8".to_string(),
            grad_end: "#0284c7".to_string(),
        },
        "violet" | "purple" => ChartTheme {
            primary: "#8b5cf6".to_string(),
            secondary: "#a78bfa".to_string(),
            accent: "#c4b5fd".to_string(),
            glow: "rgba(139, 92, 246, 0.45)".to_string(),
            grad_start: "#ede9fe".to_string(),
            grad_mid: "#a78bfa".to_string(),
            grad_end: "#7c3aed".to_string(),
        },
        _ => ChartTheme {
            primary: "#6366f1".to_string(),
            secondary: "#818cf8".to_string(),
            accent: "#a5b4fc".to_string(),
            glow: "rgba(99, 102, 241, 0.45)".to_string(),
            grad_start: "#c0c1ff".to_string(),
            grad_mid: "#818cf8".to_string(),
            grad_end: "#4f46e5".to_string(),
        },
    }
}

pub fn render_widget(widget_type: &str, params: &str) -> String {
    render_widget_with_provider(widget_type, params, None, None)
}

pub fn render_widget_with_provider(
    widget_type: &str,
    params: &str,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    let mut ctx = RenderCtx::default();
    render_widget_with_ctx(widget_type, params, provider, project_id, &mut ctx)
}

fn render_widget_with_ctx(
    widget_type: &str,
    params: &str,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    ctx: &mut RenderCtx,
) -> String {
    let p_map = parse_widget_params(params);
    match widget_type {
        "image" | "img" => render_image(&p_map, params),
        "progress_bar" => render_progress_bar_with_provider(&p_map, provider, project_id),
        "bar_graph" => render_bar_graph_with_uid(&p_map, provider, project_id, ctx.next_svg_uid()),
        "circle_graph" => render_circle_graph_with_uid(&p_map, provider, project_id, ctx.next_svg_uid()),
        "burndown" => render_burndown_with_uid(&p_map, provider, project_id, ctx.next_svg_uid()),
        "velocity" => render_velocity_with_uid(&p_map, provider, project_id, ctx.next_svg_uid()),
        "kanban" => render_kanban_with_provider(&p_map, provider, project_id),
        "task_list" => render_task_list_with_provider(&p_map, provider, project_id),
        "calendar" => render_calendar_widget_with_provider(&p_map, provider, project_id),
        _ => {
            let wt_esc = html_escape(widget_type);
            let params_esc = html_escape(params);
            format!(
                "<div class=\"nvt-widget\" data-widget=\"{wt_esc}\" data-params=\"{params_esc}\">\
                    <div class=\"nvt-widget-header\">\
                        <span class=\"nvt-widget-title\">{} Live Widget</span>\
                        <span class=\"nvt-widget-params\">{params_esc}</span>\
                    </div>\
                    <div class=\"nvt-widget-placeholder\">\
                        <span>Aktywny binding do danych projektu</span>\
                    </div>\
                </div>",
                Renderer::render_icon_svg("bar-chart")
            )
        }
    }
}

pub fn render_progress_bar(params: &HashMap<String, String>) -> String {
    render_progress_bar_with_provider(params, None, None)
}

pub fn render_progress_bar_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    let mut label = params.get("label").or_else(|| params.get("title")).cloned().unwrap_or_else(|| "Postęp atomów".to_string());
    let theme = resolve_chart_theme(
        params.get("theme").map(|s| s.as_str()),
        params.get("color").map(|s| s.as_str()),
    );
    let mut value_opt: Option<f64> = params.get("value").or_else(|| params.get("val")).and_then(|v| v.parse().ok());
    let mut max_opt: Option<f64> = params.get("max").and_then(|v| v.parse().ok());
    let mut unit = params.get("unit").cloned().unwrap_or_else(|| "%".to_string());

    if value_opt.is_none() {
        if let (Some(prov), Some(pid)) = (provider, project_id) {
            if let Some(sp) = params.get("sprint") {
                if let Some(data) = prov.get_sprint_progress(pid, sp) {
                    label = format!("Postęp sprintu: {}", data.sprint_name);
                    unit = "atomów".to_string();
                    if data.total_tasks > 0 {
                        value_opt = Some(data.completed_tasks as f64);
                        max_opt = Some(data.total_tasks as f64);
                    }
                }
            }
        }
    }

    let value = value_opt.unwrap_or(65.0);
    let max = max_opt.unwrap_or(100.0);
    let pct = if max > 0.0 { ((value / max) * 100.0).clamp(0.0, 100.0) } else { 0.0 };
    let remaining = (max - value).max(0.0);

    format!(
        "<div class=\"nvt-widget nvt-widget-chart nvt-widget-progress\" data-widget=\"progress_bar\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-widget-svg-icon\"><path d=\"M22 11.08V12a10 10 0 1 1-5.93-9.14\"/><path d=\"m9 11 3 3L22 4\"/></svg>\
                    {label}\
                </span>\
                <span class=\"nvt-badge\">{value:.0} / {max:.0} {unit} ({pct:.0}%)</span>\
            </div>\
            <div class=\"nvt-progress-track\">\
                <div class=\"nvt-progress-fill\" style=\"width: {pct:.1}%; background: linear-gradient(90deg, {grad_start} 0%, {grad_mid} 50%, {grad_end} 100%);\">\
                    <div class=\"nvt-progress-shine\"></div>\
                </div>\
            </div>\
            <div class=\"nvt-progress-footer\">\
                <span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color: {primary}; box-shadow: 0 0 6px {primary};\"></span>Zrealizowano: <strong>{pct:.1}%</strong></span>\
                <span class=\"nvt-stat-pill\">Pozostało: <strong>{remaining:.0}</strong></span>\
            </div>\
        </div>",
        grad_start = theme.grad_start,
        grad_mid = theme.grad_mid,
        grad_end = theme.grad_end,
        primary = theme.primary,
    )
}

pub fn render_bar_graph(params: &HashMap<String, String>) -> String {
    render_bar_graph_with_provider(params, None, None)
}

pub fn render_bar_graph_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    render_bar_graph_with_uid(params, provider, project_id, 0)
}

fn render_bar_graph_with_uid(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    uid: usize,
) -> String {
    let title = params.get("title").cloned().unwrap_or_else(|| "Dzienny dowóz atomów".to_string());
    let theme = resolve_chart_theme(
        params.get("theme").map(|s| s.as_str()),
        params.get("color").map(|s| s.as_str()),
    );
    let svg_h: f64 = params.get("height").and_then(|v| v.parse::<f64>().ok()).unwrap_or(160.0_f64).clamp(100.0_f64, 400.0_f64);

    let mut values: Vec<f64> = Vec::new();
    let mut labels: Vec<String> = Vec::new();

    if let Some(v_str) = params.get("values") {
        values = v_str.split(',').filter_map(|s| s.trim().parse::<f64>().ok()).collect();
    }
    if let Some(l_str) = params.get("labels") {
        labels = l_str.split(',').map(|s| s.trim().to_string()).collect();
    }

    if values.is_empty() {
        if let (Some(prov), Some(pid)) = (provider, project_id) {
            let days: i32 = params.get("days").and_then(|v| v.parse().ok()).unwrap_or(7);
            let group = params.get("group").map(|s| s.as_str());
            let stats = prov.get_daily_completed(pid, days, group);
            if !stats.is_empty() {
                values = stats.iter().map(|s| s.completed as f64).collect();
                labels = stats.iter().map(|s| {
                    if s.date.len() >= 10 {
                        s.date[5..10].to_string()
                    } else {
                        s.date.clone()
                    }
                }).collect();
            }
        }
    }

    if values.is_empty() {
        values = vec![12.0, 19.0, 15.0, 24.0, 32.0, 20.0, 28.0];
    }
    if labels.is_empty() {
        labels = vec!["Pn".to_string(), "Wt".to_string(), "Śr".to_string(), "Cz".to_string(), "Pt".to_string(), "So".to_string(), "Nd".to_string()];
    }

    let count = values.len().max(1);
    let max_val = values.iter().copied().fold(10.0_f64, |a, b| a.max(b));
    let sum: f64 = values.iter().sum();
    let avg = sum / (count as f64);

    let svg_w = 460.0;
    let pad_bottom = 30.0;
    let pad_top = 24.0;
    let chart_h = (svg_h - pad_bottom - pad_top).max(40.0);
    let col_w = svg_w / (count as f64);
    let bar_w = (col_w * 0.58).clamp(14.0, 42.0);
    let y_zero = pad_top + chart_h;
    let y_mid = pad_top + chart_h / 2.0;

    let grad_id = format!("nvtBarGrad-{uid}");
    let shadow_id = format!("nvtBarShadow-{uid}");
    let mut bars_svg = String::new();
    for (i, val) in values.iter().enumerate() {
        let x = (i as f64) * col_w + (col_w - bar_w) / 2.0;
        let h = if max_val > 0.0 { (*val / max_val) * chart_h } else { 0.0 };
        let y = pad_top + (chart_h - h);
        let center_x = x + bar_w / 2.0;
        let label = labels.get(i).map(|s| s.as_str()).unwrap_or("");
        let delay_ms = i * 70;
        let gloss_w = (bar_w * 0.28).max(3.0);

        bars_svg.push_str(&format!(
            "<g class=\"nvt-bar-group\" style=\"animation-delay: {delay_ms}ms;\">\
                <rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{bar_w:.1}\" height=\"{h:.1}\" rx=\"5\" fill=\"url(#{grad_id})\" class=\"nvt-bar-rect\" filter=\"url(#{shadow_id})\" style=\"transform-origin: {center_x:.1}px {y_zero:.1}px; animation-delay: {delay_ms}ms;\" />\
                <rect x=\"{x_gloss:.1}\" y=\"{y:.1}\" width=\"{gloss_w:.1}\" height=\"{h:.1}\" rx=\"2\" fill=\"rgba(255,255,255,0.22)\" class=\"nvt-bar-gloss\" style=\"transform-origin: {center_x:.1}px {y_zero:.1}px; animation-delay: {delay_ms}ms;\" />\
                <text x=\"{center_x:.1}\" y=\"{val_y:.1}\" text-anchor=\"middle\" class=\"nvt-svg-text-val\">{val:.0}</text>\
                <text x=\"{center_x:.1}\" y=\"{lbl_y:.1}\" text-anchor=\"middle\" class=\"nvt-svg-text-label\">{label}</text>\
            </g>",
            val_y = (y - 5.0_f64).max(12.0_f64),
            lbl_y = svg_h - 10.0,
            x_gloss = x + 2.0,
        ));
    }

    format!(
        "<div class=\"nvt-widget nvt-widget-chart\" data-widget=\"bar_graph\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-widget-svg-icon\"><line x1=\"18\" y1=\"20\" x2=\"18\" y2=\"10\"/><line x1=\"12\" y1=\"20\" x2=\"12\" y2=\"4\"/><line x1=\"6\" y1=\"20\" x2=\"6\" y2=\"14\"/></svg>\
                    {title}\
                </span>\
                <span class=\"nvt-badge\">Suma: {sum:.0}</span>\
            </div>\
            <div class=\"nvt-chart-svg-container\">\
                <svg viewBox=\"0 0 {svg_w} {svg_h}\" class=\"nvt-chart-svg\" preserveAspectRatio=\"xMidYMid meet\">\
                    <defs>\
                        <linearGradient id=\"{grad_id}\" x1=\"0%\" y1=\"0%\" x2=\"0%\" y2=\"100%\">\
                            <stop offset=\"0%\" stop-color=\"{grad_start}\" />\
                            <stop offset=\"30%\" stop-color=\"{grad_mid}\" />\
                            <stop offset=\"100%\" stop-color=\"{grad_end}\" />\
                        </linearGradient>\
                        <filter id=\"{shadow_id}\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\">\
                            <feDropShadow dx=\"0\" dy=\"3\" stdDeviation=\"3\" flood-color=\"{primary}\" flood-opacity=\"0.45\" />\
                        </filter>\
                    </defs>\
                    <line x1=\"0\" y1=\"{y_zero:.1}\" x2=\"{svg_w}\" y2=\"{y_zero:.1}\" stroke=\"rgba(255,255,255,0.08)\" stroke-width=\"1\" />\
                    <line x1=\"0\" y1=\"{y_mid:.1}\" x2=\"{svg_w}\" y2=\"{y_mid:.1}\" stroke=\"rgba(255,255,255,0.04)\" stroke-dasharray=\"4,4\" stroke-width=\"1\" />\
                    {bars_svg}\
                </svg>\
            </div>\
            <div class=\"nvt-chart-summary\">\
                <span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color: {primary}; box-shadow: 0 0 6px {primary};\"></span>Suma: <strong>{sum:.0} atomów</strong></span>\
                <span class=\"nvt-stat-pill\">Średnia: <strong>{avg:.1} / okres</strong></span>\
                <span class=\"nvt-stat-pill\">Szczyt: <strong>{max_val:.0}</strong></span>\
            </div>\
        </div>",
        grad_start = theme.grad_start,
        grad_mid = theme.grad_mid,
        grad_end = theme.grad_end,
        primary = theme.primary,
    )
}

pub fn render_circle_graph(params: &HashMap<String, String>) -> String {
    render_circle_graph_with_provider(params, None, None)
}

pub fn render_circle_graph_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    render_circle_graph_with_uid(params, provider, project_id, 0)
}

fn render_circle_graph_with_uid(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    uid: usize,
) -> String {
    let title = params.get("title").cloned().unwrap_or_else(|| "Status atomów".to_string());
    let mut done_opt: Option<f64> = params.get("done").and_then(|v| v.parse().ok());
    let mut in_prog_opt: Option<f64> = params.get("in_progress").or_else(|| params.get("active")).and_then(|v| v.parse().ok());
    let mut todo_opt: Option<f64> = params.get("todo").and_then(|v| v.parse().ok());

    if done_opt.is_none() && in_prog_opt.is_none() && todo_opt.is_none() {
        if let (Some(prov), Some(pid)) = (provider, project_id) {
            let cols = prov.get_column_distribution(pid);
            let mut d = 0.0;
            let mut p = 0.0;
            let mut t = 0.0;
            for c in &cols {
                let name_lower = c.column_name.to_lowercase();
                if name_lower.contains("done") || name_lower.contains("ukończon") || name_lower.contains("zamknięt") {
                    d += c.count as f64;
                } else if name_lower.contains("progress") || name_lower.contains("w toku") || name_lower.contains("trwa") || name_lower.contains("active") {
                    p += c.count as f64;
                } else {
                    t += c.count as f64;
                }
            }
            if d + p + t > 0.0 {
                done_opt = Some(d);
                in_prog_opt = Some(p);
                todo_opt = Some(t);
            }
        }
    }

    let done = done_opt.unwrap_or(14.0);
    let in_progress = in_prog_opt.unwrap_or(4.0);
    let total_param: Option<f64> = params.get("total").and_then(|v| v.parse().ok());
    let todo: f64 = if let Some(tot) = total_param {
        (tot - done - in_progress).max(0.0)
    } else {
        todo_opt.unwrap_or(6.0)
    };
    let total = (done + in_progress + todo).max(1.0);
    let done_pct = ((done / total) * 100.0).clamp(0.0, 100.0);
    let in_prog_pct = ((in_progress / total) * 100.0).clamp(0.0, 100.0);

    let r = 54.0;
    let circumference = 2.0 * std::f64::consts::PI * r;
    let done_dash = (done_pct / 100.0) * circumference;
    let in_prog_dash = (in_prog_pct / 100.0) * circumference;
    let in_prog_offset = -done_dash;

    let done_grad_id = format!("donutDoneGrad-{uid}");
    let prog_grad_id = format!("donutProgGrad-{uid}");
    let glow_id = format!("donutGlow-{uid}");

    format!(
        "<div class=\"nvt-widget nvt-widget-chart\" data-widget=\"circle_graph\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-widget-svg-icon\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"M12 2a10 10 0 0 1 10 10\"/></svg>\
                    {title}\
                </span>\
                <span class=\"nvt-badge\">Łącznie: {total:.0}</span>\
            </div>\
            <div class=\"nvt-donut-wrapper\">\
                <div class=\"nvt-donut-chart-box\">\
                    <svg viewBox=\"0 0 160 160\" class=\"nvt-donut-svg\">\
                        <defs>\
                            <linearGradient id=\"{done_grad_id}\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\">\
                                <stop offset=\"0%\" stop-color=\"#34d399\" />\
                                <stop offset=\"100%\" stop-color=\"#059669\" />\
                            </linearGradient>\
                            <linearGradient id=\"{prog_grad_id}\" x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\">\
                                <stop offset=\"0%\" stop-color=\"#fbbf24\" />\
                                <stop offset=\"100%\" stop-color=\"#d97706\" />\
                            </linearGradient>\
                            <filter id=\"{glow_id}\" x=\"-30%\" y=\"-30%\" width=\"160%\" height=\"160%\">\
                                <feDropShadow dx=\"0\" dy=\"0\" stdDeviation=\"4\" flood-color=\"#10b981\" flood-opacity=\"0.4\" />\
                            </filter>\
                        </defs>\
                        <circle cx=\"80\" cy=\"80\" r=\"{r}\" fill=\"none\" stroke=\"rgba(255,255,255,0.06)\" stroke-width=\"16\" />\
                        <circle cx=\"80\" cy=\"80\" r=\"{r}\" fill=\"none\" stroke=\"url(#{prog_grad_id})\" stroke-width=\"16\" \
                            stroke-dasharray=\"{in_prog_dash:.1} {circumference:.1}\" \
                            stroke-dashoffset=\"{in_prog_offset:.1}\" \
                            transform=\"rotate(-90 80 80)\" \
                            class=\"nvt-donut-segment nvt-donut-prog\" />\
                        <circle cx=\"80\" cy=\"80\" r=\"{r}\" fill=\"none\" stroke=\"url(#{done_grad_id})\" stroke-width=\"16\" \
                            stroke-dasharray=\"{done_dash:.1} {circumference:.1}\" \
                            stroke-dashoffset=\"0\" \
                            stroke-linecap=\"round\" \
                            transform=\"rotate(-90 80 80)\" \
                            filter=\"url(#{glow_id})\" \
                            class=\"nvt-donut-segment nvt-donut-done\" />\
                        <text x=\"80\" y=\"76\" text-anchor=\"middle\" class=\"nvt-donut-text-main\">{done_pct:.0}%</text>\
                        <text x=\"80\" y=\"94\" text-anchor=\"middle\" class=\"nvt-donut-text-sub\">UKOŃCZONE</text>\
                    </svg>\
                </div>\
                <div class=\"nvt-donut-legend\">\
                    <div class=\"nvt-legend-item\"><span class=\"nvt-stat-dot\" style=\"background-color:#10b981;box-shadow:0 0 8px rgba(16,185,129,0.7);\"></span><span>Ukończone:</span><strong>{done:.0} ({done_pct:.0}%)</strong></div>\
                    <div class=\"nvt-legend-item\"><span class=\"nvt-stat-dot\" style=\"background-color:#f59e0b;box-shadow:0 0 8px rgba(245,158,11,0.7);\"></span><span>W toku:</span><strong>{in_progress:.0} ({in_prog_pct:.0}%)</strong></div>\
                    <div class=\"nvt-legend-item\"><span class=\"nvt-stat-dot\" style=\"background-color:rgba(255,255,255,0.3);\"></span><span>Do zrobienia:</span><strong>{todo:.0}</strong></div>\
                </div>\
            </div>\
        </div>"
    )
}

pub fn render_burndown(params: &HashMap<String, String>) -> String {
    render_burndown_with_provider(params, None, None)
}

pub fn render_burndown_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    render_burndown_with_uid(params, provider, project_id, 0)
}

fn render_burndown_with_uid(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    uid: usize,
) -> String {
    let sprint_param = params.get("sprint").map(|s| s.as_str());
    let mut sprint_name = sprint_param.unwrap_or("Aktywny sprint").to_string();
    let theme = resolve_chart_theme(
        params.get("theme").map(|s| s.as_str()),
        params.get("color").map(|s| s.as_str()),
    );
    let svg_h: f64 = params.get("height").and_then(|v| v.parse::<f64>().ok()).unwrap_or(160.0_f64).clamp(100.0_f64, 400.0_f64);
    let show_ideal = params.get("ideal").map(|s| s != "false").unwrap_or(true);
    let show_dots = params.get("dots").map(|s| s != "false").unwrap_or(true);

    let mut values: Vec<f64> = Vec::new();
    let mut total: f64 = params.get("total").or_else(|| params.get("points")).and_then(|v| v.parse().ok()).unwrap_or(0.0);
    let mut days: usize = params.get("days").and_then(|v| v.parse().ok()).unwrap_or(0);

    if let Some(v_str) = params.get("values") {
        values = v_str.split(',').filter_map(|s| s.trim().parse::<f64>().ok()).collect();
    }

    if values.is_empty() {
        if let (Some(prov), Some(pid)) = (provider, project_id) {
            if let Some(series) = prov.get_burndown(pid, sprint_param) {
                if let Some(name) = series.sprint_name {
                    sprint_name = name;
                }
                if !series.points.is_empty() {
                    values = series.points.iter().map(|p| p.remaining as f64).collect();
                    if total <= 0.0 {
                        total = series.points.first().map(|p| p.remaining as f64).unwrap_or(30.0).max(1.0);
                    }
                    if days == 0 {
                        days = series.points.len();
                    }
                }
            }
        }
    }

    if values.is_empty() {
        values = vec![30.0, 27.0, 25.0, 21.0, 18.0, 14.0, 10.0, 7.0, 3.0, 0.0];
    }
    if total <= 0.0 {
        total = values.first().copied().unwrap_or(30.0).max(1.0);
    }
    if days == 0 {
        days = values.len();
    }

    let title = params.get("title").cloned().unwrap_or_else(|| format!("Burndown: {sprint_name}"));

    let svg_w = 460.0;
    let pad_x = 36.0;
    let pad_top = 20.0;
    let pad_bottom = 26.0;
    let plot_w = svg_w - 2.0 * pad_x;
    let plot_h = (svg_h - pad_top - pad_bottom).max(40.0);

    let num_points = values.len().max(2);
    let step_x = plot_w / ((num_points - 1) as f64);

    let mut pts = Vec::new();
    for (i, v) in values.iter().enumerate() {
        let x = pad_x + (i as f64) * step_x;
        let y = pad_top + (1.0 - (*v / total.max(1.0)).clamp(0.0, 1.0)) * plot_h;
        pts.push((x, y));
    }

    let polyline_str = pts.iter().map(|(x, y)| format!("{:.1},{:.1}", x, y)).collect::<Vec<_>>().join(" ");
    let mut area_poly = polyline_str.clone();
    area_poly.push_str(&format!(" {:.1},{:.1} {:.1},{:.1}", pts.last().unwrap().0, pad_top + plot_h, pts[0].0, pad_top + plot_h));

    let mut dots_svg = String::new();
    if show_dots {
        for (i, (x, y)) in pts.iter().enumerate() {
            let delay_ms = i * 80;
            dots_svg.push_str(&format!(
                "<circle cx=\"{x:.1}\" cy=\"{y:.1}\" r=\"4\" class=\"nvt-burndown-dot\" fill=\"{accent}\" stroke=\"{primary}\" stroke-width=\"2\" style=\"animation-delay: {delay_ms}ms;\" />\
                 <text x=\"{x:.1}\" y=\"{label_y:.1}\" text-anchor=\"middle\" class=\"nvt-svg-text-label\">D{day}</text>",
                accent = theme.accent,
                primary = theme.primary,
                label_y = pad_top + plot_h + 16.0,
                day = i + 1
            ));
        }
    }

    let current_remaining = values.last().copied().unwrap_or(0.0);
    let x_end = pad_x + plot_w;
    let y_end = pad_top + plot_h;

    let ideal_line_svg = if show_ideal {
        format!("<line x1=\"{pad_x}\" y1=\"{pad_top}\" x2=\"{x_end:.1}\" y2=\"{y_end:.1}\" stroke=\"rgba(255,255,255,0.22)\" stroke-dasharray=\"5,5\" stroke-width=\"1.5\" />")
    } else {
        String::new()
    };

    let ideal_pill_svg = if show_ideal {
        "<span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color:rgba(255,255,255,0.4);\"></span>Linia idealna</span>"
    } else {
        ""
    };

    let sprint_clean = generate_slug(&sprint_name);
    let burn_grad_id = format!("burnGrad_{sprint_clean}-{uid}");
    let burn_glow_id = format!("burnGlow_{sprint_clean}-{uid}");

    format!(
        "<div class=\"nvt-widget nvt-widget-chart\" data-widget=\"burndown\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-widget-svg-icon\"><line x1=\"22\" y1=\"12\" x2=\"2\" y2=\"12\"/><path d=\"M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\"/></svg>\
                    {title}\
                </span>\
                <span class=\"nvt-badge\">Pozostało: {current_remaining:.0} / {total:.0} pkt</span>\
            </div>\
            <div class=\"nvt-chart-svg-container\">\
                <svg viewBox=\"0 0 {svg_w} {svg_h}\" class=\"nvt-chart-svg\" preserveAspectRatio=\"xMidYMid meet\">\
                    <defs>\
                        <linearGradient id=\"{burn_grad_id}\" x1=\"0%\" y1=\"0%\" x2=\"0%\" y2=\"100%\">\
                            <stop offset=\"0%\" stop-color=\"{grad_start}\" stop-opacity=\"0.45\" />\
                            <stop offset=\"50%\" stop-color=\"{grad_mid}\" stop-opacity=\"0.2\" />\
                            <stop offset=\"100%\" stop-color=\"{grad_end}\" stop-opacity=\"0.02\" />\
                        </linearGradient>\
                        <filter id=\"{burn_glow_id}\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\">\
                            <feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"4\" flood-color=\"{primary}\" flood-opacity=\"0.6\" />\
                        </filter>\
                    </defs>\
                    {ideal_line_svg}\
                    <polygon points=\"{area_poly}\" fill=\"url(#{burn_grad_id})\" />\
                    <polyline points=\"{polyline_str}\" fill=\"none\" stroke=\"{accent}\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\" filter=\"url(#{burn_glow_id})\" class=\"nvt-burndown-line\" />\
                    {dots_svg}\
                </svg>\
            </div>\
            <div class=\"nvt-chart-summary\">\
                {ideal_pill_svg}\
                <span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color:{primary};box-shadow:0 0 6px {primary};\"></span>Faktyczny dowóz</span>\
                <span class=\"nvt-stat-pill\">Dni: <strong>{days}</strong></span>\
            </div>\
        </div>",
        grad_start = theme.grad_start,
        grad_mid = theme.grad_mid,
        grad_end = theme.grad_end,
        primary = theme.primary,
        accent = theme.accent,
    )
}

pub fn render_velocity(params: &HashMap<String, String>) -> String {
    render_velocity_with_provider(params, None, None)
}

pub fn render_velocity_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    render_velocity_with_uid(params, provider, project_id, 0)
}

fn render_velocity_with_uid(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
    uid: usize,
) -> String {
    let theme = resolve_chart_theme(
        params.get("theme").map(|s| s.as_str()),
        params.get("color").map(|s| s.as_str()),
    );
    let title = params.get("title").cloned().unwrap_or_else(|| "Wykres Velocity Sprintów".to_string());
    let svg_h: f64 = params.get("height").and_then(|v| v.parse::<f64>().ok()).unwrap_or(160.0_f64).clamp(100.0_f64, 400.0_f64);
    let target: f64 = params.get("target").and_then(|v| v.parse().ok()).unwrap_or(30.0);
    let limit: i32 = params.get("limit").and_then(|v| v.parse().ok()).unwrap_or(5);

    let mut values: Vec<f64> = Vec::new();
    let mut labels: Vec<String> = Vec::new();

    if let Some(v_str) = params.get("values") {
        values = v_str.split(',').filter_map(|s| s.trim().parse::<f64>().ok()).collect();
    }

    if values.is_empty() {
        if let (Some(prov), Some(pid)) = (provider, project_id) {
            let stats = prov.get_velocity(pid, limit);
            if !stats.is_empty() {
                values = stats.iter().map(|s| s.velocity).collect();
                labels = stats.iter().map(|s| s.sprint_name.clone()).collect();
            }
        }
    }

    if values.is_empty() {
        values = vec![22.0, 28.0, 26.0, 34.0, 38.0];
    }
    if labels.is_empty() {
        labels = (1..=values.len()).map(|i| format!("Sprint {i}")).collect();
    }

    let count = values.len().max(1);
    let max_val = values.iter().copied().fold(target, |a, b| a.max(b)) * 1.15;
    let sum: f64 = values.iter().sum();
    let avg = sum / (count as f64);

    let svg_w = 460.0;
    let pad_bottom = 28.0;
    let pad_top = 22.0;
    let chart_h = (svg_h - pad_bottom - pad_top).max(40.0);
    let col_w = svg_w / (count as f64);
    let bar_w = (col_w * 0.48).clamp(16.0, 48.0);
    let y_zero = pad_top + chart_h;
    let target_y = pad_top + (1.0 - (target / max_val.max(1.0))) * chart_h;

    let velo_grad_id = format!("veloGrad-{uid}");
    let velo_glow_id = format!("veloGlow-{uid}");
    let mut bars_svg = String::new();
    for (i, val) in values.iter().enumerate() {
        let x = (i as f64) * col_w + (col_w - bar_w) / 2.0;
        let h = (*val / max_val.max(1.0)) * chart_h;
        let y = pad_top + (chart_h - h);
        let center_x = x + bar_w / 2.0;
        let sprint_label = labels.get(i).cloned().unwrap_or_else(|| format!("Sprint {}", i + 1));
        let delay_ms = i * 70;
        let gloss_w = (bar_w * 0.28).max(3.0);

        bars_svg.push_str(&format!(
            "<g class=\"nvt-bar-group\" style=\"animation-delay: {delay_ms}ms;\">\
                <rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{bar_w:.1}\" height=\"{h:.1}\" rx=\"5\" fill=\"url(#{velo_grad_id})\" class=\"nvt-bar-rect\" filter=\"url(#{velo_glow_id})\" style=\"transform-origin: {center_x:.1}px {y_zero:.1}px; animation-delay: {delay_ms}ms;\" />\
                <rect x=\"{x_gloss:.1}\" y=\"{y:.1}\" width=\"{gloss_w:.1}\" height=\"{h:.1}\" rx=\"2\" fill=\"rgba(255,255,255,0.25)\" class=\"nvt-bar-gloss\" style=\"transform-origin: {center_x:.1}px {y_zero:.1}px; animation-delay: {delay_ms}ms;\" />\
                <text x=\"{center_x:.1}\" y=\"{val_y:.1}\" text-anchor=\"middle\" class=\"nvt-svg-text-val\">{val:.0}</text>\
                <text x=\"{center_x:.1}\" y=\"{lbl_y:.1}\" text-anchor=\"middle\" class=\"nvt-svg-text-label\">{sprint_label}</text>\
            </g>",
            val_y = (y - 5.0).max(12.0),
            lbl_y = svg_h - 10.0,
            x_gloss = x + 2.0,
        ));
    }

    let svg_w_minus = svg_w - 8.0;
    let target_y_minus = target_y - 4.0;

    format!(
        "<div class=\"nvt-widget nvt-widget-chart\" data-widget=\"velocity\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"15\" height=\"15\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-widget-svg-icon\"><polygon points=\"13 2 3 14 12 14 11 22 21 10 12 10 13 2\"/></svg>\
                    {title}\
                </span>\
                <span class=\"nvt-badge\">Średnia: {avg:.1} pkt/sprint</span>\
            </div>\
            <div class=\"nvt-chart-svg-container\">\
                <svg viewBox=\"0 0 {svg_w} {svg_h}\" class=\"nvt-chart-svg\" preserveAspectRatio=\"xMidYMid meet\">\
                    <defs>\
                        <linearGradient id=\"{velo_grad_id}\" x1=\"0%\" y1=\"0%\" x2=\"0%\" y2=\"100%\">\
                            <stop offset=\"0%\" stop-color=\"{grad_start}\" />\
                            <stop offset=\"50%\" stop-color=\"{grad_mid}\" />\
                            <stop offset=\"100%\" stop-color=\"{grad_end}\" />\
                        </linearGradient>\
                        <filter id=\"{velo_glow_id}\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\">\
                            <feDropShadow dx=\"0\" dy=\"3\" stdDeviation=\"3\" flood-color=\"{primary}\" flood-opacity=\"0.4\" />\
                        </filter>\
                    </defs>\
                    <line x1=\"0\" y1=\"{target_y:.1}\" x2=\"{svg_w}\" y2=\"{target_y:.1}\" stroke=\"#f59e0b\" stroke-dasharray=\"4,4\" stroke-width=\"1.5\" />\
                    <text x=\"{svg_w_minus:.1}\" y=\"{target_y_minus:.1}\" text-anchor=\"end\" class=\"nvt-target-text\">Cel: {target:.0}</text>\
                    {bars_svg}\
                </svg>\
            </div>\
            <div class=\"nvt-chart-summary\">\
                <span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color:{primary};box-shadow:0 0 6px {primary};\"></span>Velocity sprintu</span>\
                <span class=\"nvt-stat-pill\"><span class=\"nvt-stat-dot\" style=\"background-color:#f59e0b;box-shadow:0 0 6px #f59e0b;\"></span>Cel ({target:.0} pkt)</span>\
                <span class=\"nvt-stat-pill\">Sprinty: <strong>{count}</strong></span>\
            </div>\
        </div>",
        grad_start = theme.grad_start,
        grad_mid = theme.grad_mid,
        grad_end = theme.grad_end,
        primary = theme.primary,
    )
}

fn priority_meta(priority: &str) -> (&'static str, &'static str) {
    match priority.trim().to_lowercase().as_str() {
        "critical" => ("critical", "Krytyczny"),
        "high" => ("high", "Wysoki"),
        "medium" => ("medium", "Średni"),
        "low" => ("low", "Niski"),
        _ => ("none", "Brak"),
    }
}

pub fn format_short_id(id: &str, short_id: Option<&str>) -> String {
    if let Some(s) = short_id.map(str::trim).filter(|s| !s.is_empty()) {
        return s.to_string();
    }
    match id.char_indices().nth(4) {
        Some((idx, _)) => id[..idx].to_lowercase(),
        None => id.to_lowercase(),
    }
}

fn resolve_widget_project_id<'a>(
    params: &'a HashMap<String, String>,
    project_id: Option<&'a str>,
) -> Option<&'a str> {
    match params.get("project").map(|s| s.trim()) {
        Some("all") | Some("*") => None,
        Some("current") | None => project_id.filter(|s| !s.trim().is_empty()),
        Some(custom) if !custom.is_empty() => Some(custom),
        _ => project_id.filter(|s| !s.trim().is_empty()),
    }
}

fn pluralize_tasks_pl(count: usize) -> &'static str {
    if count == 1 {
        "zadanie"
    } else {
        let mod100 = count % 100;
        let mod10 = count % 10;
        if (2..=4).contains(&mod10) && !(12..=14).contains(&mod100) {
            "zadania"
        } else {
            "zadań"
        }
    }
}

fn priority_sort_rank(priority: &str) -> u8 {
    match priority.trim().to_lowercase().as_str() {
        "critical" => 0,
        "high" => 1,
        "medium" => 2,
        "low" => 3,
        _ => 4,
    }
}

fn parse_widget_sprint(params: &HashMap<String, String>) -> Option<String> {
    params
        .get("sprint")
        .map(|s| s.trim().trim_matches('"').trim_matches('\'').to_string())
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("all"))
}

fn parse_widget_sort(params: &HashMap<String, String>) -> Option<&'static str> {
    match params
        .get("sort")
        .map(|s| s.trim().trim_matches('"').trim_matches('\'').to_lowercase())
        .as_deref()
    {
        Some("priority") | Some("prio") => Some("priority"),
        Some("due_date") | Some("due") | Some("date") => Some("due_date"),
        _ => None,
    }
}

fn format_sort_badge(sort: Option<&str>) -> String {
    match sort {
        Some("priority") => " • sort: priorytet".to_string(),
        Some("due_date") => " • sort: termin".to_string(),
        _ => String::new(),
    }
}

/// Renders a live `task_list{...}` widget via `NvtLiveDataProvider`.
pub fn render_task_list_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    let filter = match params
        .get("filter")
        .map(|s| s.trim().to_lowercase())
        .as_deref()
    {
        Some("completed") | Some("done") => "completed",
        Some("overdue") => "overdue",
        Some("all") => "all",
        _ => "incomplete",
    };

    let prio_filter = params
        .get("priority")
        .map(|s| s.trim().to_lowercase())
        .filter(|p| matches!(p.as_str(), "critical" | "high" | "medium" | "low" | "none"));

    let group_filter = params
        .get("group")
        .map(|s| s.trim().to_string())
        .filter(|g| !g.is_empty() && !g.eq_ignore_ascii_case("all") && !g.eq_ignore_ascii_case("wszystkie grupy"));

    let sprint_filter = parse_widget_sprint(params);
    let sort_param = parse_widget_sort(params);
    let sprint_attr = sprint_filter
        .as_deref()
        .map(|s| format!(" data-sprint=\"{}\"", html_escape(s)))
        .unwrap_or_default();
    let sort_attr = sort_param
        .map(|s| format!(" data-sort=\"{s}\""))
        .unwrap_or_default();
    let sprint_badge = sprint_filter
        .as_deref()
        .map(|s| {
            let label = if s.eq_ignore_ascii_case("active") {
                "aktywny".to_string()
            } else {
                html_escape(s)
            };
            format!(" • sprint: {label}")
        })
        .unwrap_or_default();
    let sort_badge = format_sort_badge(sort_param);

    let limit: usize = params
        .get("limit")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(10)
        .clamp(1, 50);

    let default_title = match filter {
        "completed" => "Ukończone zadania",
        "overdue" => "Zaległe zadania",
        "all" => "Wszystkie zadania",
        _ => "Lista zadań",
    };
    let title = params
        .get("title")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_title.to_string());
    let title_esc = html_escape(&title);

    let filter_label = match filter {
        "completed" => "ukończone",
        "overdue" => "zaległe",
        "all" => "wszystkie",
        _ => "otwarte",
    };

    let today_str = chrono::Local::now()
        .naive_local()
        .date()
        .format("%Y-%m-%d")
        .to_string();

    let Some(prov) = provider else {
        return format!(
            "<div class=\"nvt-widget nvt-widget-task-list\" data-widget=\"task_list\" data-filter=\"{filter}\"{sprint_attr}{sort_attr}>\
                <div class=\"nvt-widget-header\">\
                    <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                    <span class=\"nvt-badge\">{filter_label}{sprint_badge}{sort_badge} • limit {limit}</span>\
                </div>\
                <div class=\"nvt-widget-placeholder\">\
                    <span>Podgląd listy zadań na żywo — połącz z bazą SQLite projektu, aby wyświetlić zadania.</span>\
                </div>\
            </div>",
            Renderer::render_icon_svg("list-todo")
        );
    };

    let proj_filter = resolve_widget_project_id(params, project_id);

    let widget_opts = TaskWidgetOptions {
        sprint: sprint_filter.as_deref(),
        sort: sort_param,
    };
    let mut items = prov.query_task_list_ext(
        &TaskListQuery {
            project_id: proj_filter,
            filter,
            priority: prio_filter.as_deref(),
            group: group_filter.as_deref(),
            today: &today_str,
            limit,
        },
        &widget_opts,
    );

    if let Some(sort_mode) = sort_param {
        match sort_mode {
            "priority" => items.sort_by(|a, b| {
                a.is_done
                    .cmp(&b.is_done)
                    .then_with(|| priority_sort_rank(&a.priority).cmp(&priority_sort_rank(&b.priority)))
                    .then_with(|| {
                        let da = a.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                        let db = b.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                        da.cmp(db)
                    })
            }),
            "due_date" => items.sort_by(|a, b| {
                let da = a.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                let db = b.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                a.is_done
                    .cmp(&b.is_done)
                    .then_with(|| da.cmp(db))
                    .then_with(|| priority_sort_rank(&a.priority).cmp(&priority_sort_rank(&b.priority)))
            }),
            _ => {}
        }
    }

    let prio_badge = prio_filter
        .as_deref()
        .map(|p| format!(" • prio: {}", priority_meta(p).1))
        .unwrap_or_default();

    if items.is_empty() {
        return format!(
            "<div class=\"nvt-widget nvt-widget-task-list\" data-widget=\"task_list\" data-filter=\"{filter}\"{sprint_attr}{sort_attr}>\
                <div class=\"nvt-widget-header\">\
                    <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                    <span class=\"nvt-badge\">0 zadań • {filter_label}{prio_badge}{sprint_badge}{sort_badge}</span>\
                </div>\
                <div class=\"nvt-widget-placeholder\">\
                    <span>Brak zadań spełniających wybrane kryteria.</span>\
                </div>\
            </div>",
            Renderer::render_icon_svg("list-todo")
        );
    }

    let check_svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"11\" height=\"11\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"/></svg>";

    let rows_html: String = items
        .iter()
        .map(|item| {
            let id_esc = html_escape(&item.id);
            let short_esc = html_escape(&item.short_id);
            let item_title_esc = html_escape(&item.title);
            let (prio_slug, prio_label) = priority_meta(&item.priority);
            let col_name_esc = html_escape(&item.column_name);
            let col_color_safe = resolve_nvt_color(&item.column_color);

            let due_day = item
                .due_date
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.get(..10).unwrap_or(s));
            let is_overdue = !item.is_done && due_day.map(|d| d < today_str.as_str()).unwrap_or(false);

            let mut row_classes = vec!["nvt-task-row"];
            if item.is_done {
                row_classes.push("is-done");
            }
            if item.is_active {
                row_classes.push("is-active");
            }
            if is_overdue {
                row_classes.push("is-overdue");
            }

            let check_cls = if item.is_done {
                "nvt-task-check is-checked"
            } else {
                "nvt-task-check"
            };
            let check_inner = if item.is_done { check_svg } else { "" };
            let pressed_attr = if item.is_done { "true" } else { "false" };

            let due_html = if let Some(day) = due_day {
                let day_esc = html_escape(day);
                let overdue_cls = if is_overdue { " is-overdue" } else { "" };
                let overdue_tag = if is_overdue { " • Zaległe" } else { "" };
                format!(
                    "<span class=\"nvt-task-due{overdue_cls}\" title=\"Termin: {day_esc}\">{}{day_esc}{overdue_tag}</span>",
                    Renderer::render_icon_svg("clock")
                )
            } else {
                String::new()
            };

            format!(
                "<div class=\"{}\" data-task-id=\"{id_esc}\" data-nvt-action=\"open-task\" role=\"button\" tabindex=\"0\">\
                    <button type=\"button\" class=\"{check_cls}\" data-nvt-action=\"toggle-task\" data-task-id=\"{id_esc}\" aria-label=\"Przełącz status zadania\" aria-pressed=\"{pressed_attr}\" title=\"Przełącz status ukończenia\">{check_inner}</button>\
                    <span class=\"nvt-task-row-title\">{item_title_esc}</span>\
                    <div class=\"nvt-task-row-meta\">\
                        <span class=\"nvt-task-row-id\">#{short_esc}</span>\
                        <span class=\"nvt-prio-pill nvt-prio-{prio_slug}\">{prio_label}</span>\
                        {due_html}\
                        <span class=\"nvt-task-col-badge\" style=\"--nvt-col-color: {col_color_safe};\"><span class=\"nvt-task-col-dot\"></span>{col_name_esc}</span>\
                    </div>\
                </div>",
                row_classes.join(" ")
            )
        })
        .collect();

    let count = items.len();
    let noun = pluralize_tasks_pl(count);

    format!(
        "<div class=\"nvt-widget nvt-widget-task-list\" data-widget=\"task_list\" data-filter=\"{filter}\"{sprint_attr}{sort_attr}>\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                <span class=\"nvt-badge\">{count} {noun} • {filter_label}{prio_badge}{sprint_badge}{sort_badge}</span>\
            </div>\
            <div class=\"nvt-task-list-rows\">{rows_html}</div>\
        </div>",
        Renderer::render_icon_svg("list-todo")
    )
}

/// Renders a live `kanban{...}` widget via `NvtLiveDataProvider`.
pub fn render_kanban_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    let limit: usize = params
        .get("limit")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(5)
        .clamp(1, 50);

    let compact = params
        .get("compact")
        .map(|s| matches!(s.trim().to_lowercase().as_str(), "true" | "1" | "yes"))
        .unwrap_or(false);

    let group_filter = params
        .get("group")
        .map(|s| s.trim().to_string())
        .filter(|g| !g.is_empty() && !g.eq_ignore_ascii_case("all") && !g.eq_ignore_ascii_case("wszystkie grupy"));

    let sprint_filter = parse_widget_sprint(params);
    let sort_param = parse_widget_sort(params);
    let sprint_attr = sprint_filter
        .as_deref()
        .map(|s| format!(" data-sprint=\"{}\"", html_escape(s)))
        .unwrap_or_default();
    let sort_attr = sort_param
        .map(|s| format!(" data-sort=\"{s}\""))
        .unwrap_or_default();
    let sprint_badge = sprint_filter
        .as_deref()
        .map(|s| {
            let label = if s.eq_ignore_ascii_case("active") {
                "aktywny".to_string()
            } else {
                html_escape(s)
            };
            format!(" • sprint: {label}")
        })
        .unwrap_or_default();
    let sort_badge = format_sort_badge(sort_param);

    let default_title = if let Some(ref grp) = group_filter {
        format!("Tablica Kanban • {grp}")
    } else {
        "Tablica Kanban".to_string()
    };
    let title = params
        .get("title")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(default_title);
    let title_esc = html_escape(&title);

    let compact_cls = if compact { " is-compact" } else { "" };
    let compact_attr = if compact { "true" } else { "false" };

    let proj_filter = resolve_widget_project_id(params, project_id);

    let (Some(prov), Some(pid)) = (provider, proj_filter) else {
        let placeholder_msg = if provider.is_none() {
            "Podgląd tablicy Kanban na żywo — połącz z bazą SQLite projektu, aby wyświetlić kolumny i zadania."
        } else {
            "Wybierz kontekst projektu, aby wyświetlić tablicę Kanban."
        };
        return format!(
            "<div class=\"nvt-widget nvt-widget-chart nvt-widget-kanban-embed{compact_cls}\" data-widget=\"kanban\" data-compact=\"{compact_attr}\"{sprint_attr}{sort_attr}>\
                <div class=\"nvt-widget-header\">\
                    <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                    <span class=\"nvt-badge\">Podgląd{sprint_badge}{sort_badge}</span>\
                </div>\
                <div class=\"nvt-widget-placeholder\">\
                    <span>{placeholder_msg}</span>\
                </div>\
            </div>",
            Renderer::render_icon_svg("kanban")
        );
    };

    let widget_opts = TaskWidgetOptions {
        sprint: sprint_filter.as_deref(),
        sort: sort_param,
    };
    let mut columns = prov.query_kanban_board_ext(pid, group_filter.as_deref(), limit, &widget_opts);

    if let Some(sort_mode) = sort_param {
        for col in &mut columns {
            match sort_mode {
                "priority" => col.cards.sort_by(|a, b| {
                    priority_sort_rank(&a.priority)
                        .cmp(&priority_sort_rank(&b.priority))
                        .then_with(|| {
                            let da = a.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                            let db = b.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                            da.cmp(db)
                        })
                }),
                "due_date" => col.cards.sort_by(|a, b| {
                    let da = a.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                    let db = b.due_date.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("9999-99-99");
                    da.cmp(db)
                        .then_with(|| priority_sort_rank(&a.priority).cmp(&priority_sort_rank(&b.priority)))
                }),
                _ => {}
            }
        }
    }

    if columns.is_empty() {
        return format!(
            "<div class=\"nvt-widget nvt-widget-chart nvt-widget-kanban-embed{compact_cls}\" data-widget=\"kanban\" data-compact=\"{compact_attr}\"{sprint_attr}{sort_attr}>\
                <div class=\"nvt-widget-header\">\
                    <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                    <span class=\"nvt-badge\">0 kolumn{sprint_badge}{sort_badge}</span>\
                </div>\
                <div class=\"nvt-widget-placeholder\">\
                    <span>Brak kolumn Kanban w tym projekcie.</span>\
                </div>\
            </div>",
            Renderer::render_icon_svg("kanban")
        );
    }

    let total_tasks: usize = columns.iter().map(|c| c.total_count).sum();
    let total_noun = pluralize_tasks_pl(total_tasks);
    let col_count = columns.len();
    let today_str = chrono::Local::now()
        .naive_local()
        .date()
        .format("%Y-%m-%d")
        .to_string();
    let check_svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"/></svg>";

    let cols_html: String = columns
        .iter()
        .map(|col| {
            let col_name_esc = html_escape(&col.name);
            let col_color_safe = resolve_nvt_color(&col.color);
            let col_done_cls = if col.is_done { " is-done-col" } else { "" };

            let cards_html = if col.cards.is_empty() {
                "<div class=\"nvt-kanban-col-empty\">Brak zadań</div>".to_string()
            } else {
                col.cards
                    .iter()
                    .map(|card| {
                        let card_id_esc = html_escape(&card.id);
                        let card_short_esc = html_escape(&card.short_id);
                        let card_title_esc = html_escape(&card.title);
                        let (prio_slug, prio_label) = priority_meta(&card.priority);
                        let card_is_done = card.is_done || col.is_done;

                        let mut card_classes = vec!["nvt-kanban-card".to_string()];
                        card_classes.push(format!("nvt-prio-accent-{prio_slug}"));
                        if card.is_active {
                            card_classes.push("is-active".to_string());
                        }
                        if card_is_done {
                            card_classes.push("is-done".to_string());
                        }
                        let check_cls = if card_is_done {
                            "nvt-kanban-card-check is-checked"
                        } else {
                            "nvt-kanban-card-check"
                        };
                        let check_inner = if card_is_done { check_svg } else { "" };
                        let pressed_attr = if card_is_done { "true" } else { "false" };

                        let due_html = if !compact {
                            card.due_date
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(|s| s.get(..10).unwrap_or(s))
                                .map(|day| {
                                    let is_overdue = !card_is_done && day < today_str.as_str();
                                    let overdue_cls = if is_overdue { " is-overdue" } else { "" };
                                    format!(
                                        "<span class=\"nvt-kanban-card-due{overdue_cls}\">{}</span>",
                                        html_escape(day)
                                    )
                                })
                                .unwrap_or_default()
                        } else {
                            String::new()
                        };

                        format!(
                            "<div class=\"{}\" data-task-id=\"{card_id_esc}\" data-nvt-action=\"open-task\" role=\"button\" tabindex=\"0\">\
                                <div class=\"nvt-kanban-card-top\">\
                                    <button type=\"button\" class=\"{check_cls}\" data-nvt-action=\"toggle-task\" data-task-id=\"{card_id_esc}\" aria-label=\"Przełącz status zadania\" aria-pressed=\"{pressed_attr}\" title=\"Przełącz status ukończenia\">{check_inner}</button>\
                                    <div class=\"nvt-kanban-card-title\">{card_title_esc}</div>\
                                </div>\
                                <div class=\"nvt-kanban-card-meta\">\
                                    <span class=\"nvt-kanban-card-id\">#{card_short_esc}</span>\
                                    <span class=\"nvt-prio-pill nvt-prio-{prio_slug}\">{prio_label}</span>\
                                    {due_html}\
                                </div>\
                            </div>",
                            card_classes.join(" ")
                        )
                    })
                    .collect::<String>()
            };

            let more_html = if col.total_count > col.cards.len() {
                let extra = col.total_count - col.cards.len();
                format!("<div class=\"nvt-kanban-col-more\">+{extra} więcej</div>")
            } else {
                String::new()
            };

            format!(
                "<div class=\"nvt-kanban-col-preview{col_done_cls}\" style=\"--nvt-col-color: {col_color_safe};\">\
                    <div class=\"nvt-col-header\">\
                        <span class=\"nvt-col-title-wrap\"><span class=\"nvt-col-dot\"></span>{col_name_esc}</span>\
                        <span class=\"nvt-col-badge\">{count}</span>\
                    </div>\
                    <div class=\"nvt-kanban-col-cards\">{cards_html}{more_html}</div>\
                </div>",
                count = col.total_count
            )
        })
        .collect();

    format!(
        "<div class=\"nvt-widget nvt-widget-chart nvt-widget-kanban-embed{compact_cls}\" data-widget=\"kanban\" data-compact=\"{compact_attr}\"{sprint_attr}{sort_attr}>\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                <span class=\"nvt-badge\">{total_tasks} {total_noun} • {col_count} kol.{sprint_badge}{sort_badge}</span>\
            </div>\
            <div class=\"nvt-kanban-embed-grid\">{cols_html}</div>\
        </div>",
        Renderer::render_icon_svg("kanban")
    )
}

fn extract_quoted_param(raw: &str, key: &str) -> Option<String> {
    for quote in ['"', '\''] {
        let pattern = format!("{key}={quote}");
        if let Some(pos) = raw.find(&pattern) {
            let start = pos + pattern.len();
            if let Some(end) = raw[start..].find(quote) {
                return Some(raw[start..start + end].to_string());
            }
        }
    }
    None
}

fn format_css_dimension(val: &str) -> String {
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.eq_ignore_ascii_case("full") {
        return "100%".to_string();
    }
    if trimmed.eq_ignore_ascii_case("half") {
        return "50%".to_string();
    }
    // Jeśli to pojedyncza liczba np. "400" lub "20.5" -> dodaj "px"
    if trimmed.chars().all(|c| c.is_ascii_digit() || c == '.') {
        format!("{}px", trimmed)
    } else {
        trimmed.to_string()
    }
}

pub fn render_image(p_map: &HashMap<String, String>, raw_params: &str) -> String {
    // 1. Ekstrakcja parametru src / url
    let mut src = p_map.get("src").or_else(|| p_map.get("url")).cloned();

    // Jeśli nie ma lub był rozcięty przez przecinki wewnątrz cudzysłowu (np. data:image/png;base64,...)
    if let Some(src_match) = extract_quoted_param(raw_params, "src").or_else(|| extract_quoted_param(raw_params, "url")) {
        src = Some(src_match);
    } else if src.is_none() {
        // Fallback: sprawdź czy pierwszy parametr bez nazwy to ścieżka / URL
        let trimmed = raw_params.trim();
        let first_part = trimmed.split(',').next().unwrap_or("").trim();
        if !first_part.contains('=') && !first_part.is_empty() {
            let clean = first_part.trim_matches('"').trim_matches('\'').trim();
            if clean.starts_with("http://") || clean.starts_with("https://") || clean.starts_with("data:") ||
               clean.starts_with('/') || clean.starts_with("./") || clean.starts_with("../") ||
               clean.ends_with(".png") || clean.ends_with(".jpg") || clean.ends_with(".jpeg") ||
               clean.ends_with(".webp") || clean.ends_with(".svg") || clean.ends_with(".gif") || clean.ends_with(".bmp") {
                src = Some(clean.to_string());
            }
        }
    }

    let src = src.unwrap_or_default();
    if src.is_empty() {
        return "<div class=\"nvt-image-wrapper nvt-image-error\"><div class=\"nvt-image-error-text\">⚠️ Brak źródła obrazka (podaj src=\"...\")</div></div>".to_string();
    }

    // 2. Alt / Caption / Title
    let alt = if let Some(alt_val) = extract_quoted_param(raw_params, "alt") {
        alt_val
    } else {
        p_map.get("alt").cloned().unwrap_or_default()
    };

    let caption = extract_quoted_param(raw_params, "caption")
        .or_else(|| extract_quoted_param(raw_params, "title"))
        .or_else(|| p_map.get("caption").or_else(|| p_map.get("title")).cloned());

    // 3. Rozmiar: width, height, scale, max_width
    let mut img_styles = Vec::new();
    let mut wrapper_styles = Vec::new();

    // Szerokość
    if let Some(w) = p_map.get("width").or_else(|| p_map.get("w")) {
        let w_val = format_css_dimension(w);
        img_styles.push(format!("width: {};", w_val));
        if !p_map.contains_key("height") && !p_map.contains_key("h") {
            img_styles.push("height: auto;".to_string());
        }
    }

    // Wysokość
    if let Some(h) = p_map.get("height").or_else(|| p_map.get("h")) {
        let h_val = format_css_dimension(h);
        img_styles.push(format!("height: {};", h_val));
    }

    // Skalowanie (scale) - np. scale=0.8, scale="75%", scale=1.2, scale=50
    if let Some(scale) = p_map.get("scale") {
        let s_trimmed = scale.trim().trim_matches('"').trim_matches('\'');
        if let Ok(num) = s_trimmed.parse::<f64>() {
            let pct = if num > 5.0 {
                num.clamp(5.0, 100.0)
            } else {
                (num * 100.0).clamp(5.0, 500.0)
            };
            img_styles.push(format!("width: {:.1}%; max-width: {:.1}%;", pct, pct));
            wrapper_styles.push(format!("max-width: {:.1}%;", pct));
        } else if s_trimmed.ends_with('%') {
            let pct_val = s_trimmed.trim_end_matches('%').trim();
            if let Ok(num) = pct_val.parse::<f64>() {
                let pct = num.clamp(5.0, 500.0);
                img_styles.push(format!("width: {:.1}%; max-width: {:.1}%;", pct, pct));
                wrapper_styles.push(format!("max-width: {:.1}%;", pct));
            } else {
                img_styles.push(format!("width: {}; max-width: {};", s_trimmed, s_trimmed));
                wrapper_styles.push(format!("max-width: {};", s_trimmed));
            }
        }
    }

    // Max-width
    if let Some(mw) = p_map.get("max_width").or_else(|| p_map.get("max-width")) {
        img_styles.push(format!("max-width: {};", format_css_dimension(mw)));
    } else {
        img_styles.push("max-width: 100%;".to_string());
    }

    // Fit (object-fit)
    if let Some(fit) = p_map.get("fit").or_else(|| p_map.get("object_fit")).or_else(|| p_map.get("object-fit")) {
        img_styles.push(format!("object-fit: {};", fit.trim()));
    }

    // Zaokrąglenie (radius / r)
    if let Some(r) = p_map.get("radius").or_else(|| p_map.get("r")) {
        img_styles.push(format!("border-radius: {};", format_css_dimension(r)));
    } else {
        img_styles.push("border-radius: 8px;".to_string());
    }

    // Obramowanie (border)
    if let Some(b) = p_map.get("border") {
        let b_val = if b.starts_with('#') || b.starts_with("rgb") || b.starts_with("var(") {
            format!("1px solid {}", b)
        } else if b == "true" {
            "1px solid var(--border, rgba(255,255,255,0.15))".to_string()
        } else {
            b.clone()
        };
        img_styles.push(format!("border: {};", b_val));
    }

    // Cień (shadow)
    if let Some(s) = p_map.get("shadow") {
        if s == "true" || s == "yes" || s == "1" {
            img_styles.push("box-shadow: 0 10px 30px -5px rgba(0, 0, 0, 0.5), 0 0 15px -3px rgba(99, 102, 241, 0.15);".to_string());
        } else if s != "false" && s != "none" {
            img_styles.push(format!("box-shadow: {};", s));
        }
    }

    // Marginesy (margin / m)
    let mut custom_margin = false;
    if let Some(m) = extract_quoted_param(raw_params, "margin")
        .or_else(|| extract_quoted_param(raw_params, "m"))
        .or_else(|| p_map.get("margin").or_else(|| p_map.get("m")).cloned()) {
        wrapper_styles.push(format!("margin: {};", format_css_dimension(&m)));
        custom_margin = true;
    }
    if let Some(mt) = p_map.get("margin_top").or_else(|| p_map.get("mt")) {
        wrapper_styles.push(format!("margin-top: {};", format_css_dimension(mt)));
        custom_margin = true;
    }
    if let Some(mb) = p_map.get("margin_bottom").or_else(|| p_map.get("mb")) {
        wrapper_styles.push(format!("margin-bottom: {};", format_css_dimension(mb)));
        custom_margin = true;
    }
    if let Some(ml) = p_map.get("margin_left").or_else(|| p_map.get("ml")) {
        wrapper_styles.push(format!("margin-left: {};", format_css_dimension(ml)));
        custom_margin = true;
    }
    if let Some(mr) = p_map.get("margin_right").or_else(|| p_map.get("mr")) {
        wrapper_styles.push(format!("margin-right: {};", format_css_dimension(mr)));
        custom_margin = true;
    }

    // Wyrównanie (align)
    let align = p_map.get("align").map(|s| s.as_str()).unwrap_or("center");
    let align_class = match align {
        "left" => "nvt-image-align-left",
        "right" => "nvt-image-align-right",
        _ => "nvt-image-align-center",
    };

    if !custom_margin {
        match align {
            "center" => wrapper_styles.push("margin: 20px auto;".to_string()),
            "left" => wrapper_styles.push("margin: 16px 0;".to_string()),
            "right" => wrapper_styles.push("margin: 16px 0; margin-left: auto;".to_string()),
            _ => wrapper_styles.push("margin: 20px auto;".to_string()),
        }
    }

    let wrapper_style_str = if wrapper_styles.is_empty() {
        String::new()
    } else {
        format!(" style=\"{}\"", wrapper_styles.join(" "))
    };

    let img_style_str = if img_styles.is_empty() {
        String::new()
    } else {
        format!(" style=\"{}\"", img_styles.join(" "))
    };

    let caption_html = if let Some(cap) = caption {
        format!("<figcaption class=\"nvt-image-caption\">{}</figcaption>", html_escape(&cap))
    } else {
        String::new()
    };

    let alt_escaped = html_escape(&alt);
    let src_escaped = safe_url(&src);

    format!(
        "<figure class=\"nvt-image-wrapper {}\"{}>\
            <img src=\"{}\" alt=\"{}\" class=\"nvt-image\"{} loading=\"lazy\" />\
            {}\
        </figure>",
        align_class,
        wrapper_style_str,
        src_escaped,
        alt_escaped,
        img_style_str,
        caption_html,
    )
}

fn split_event_date_time(raw: &str) -> (&str, Option<&str>) {
    let trimmed = raw.trim();
    if let Some((d, t)) = trimmed.split_once('T') {
        (d, Some(t.get(..5).unwrap_or(t)))
    } else if let Some((d, t)) = trimmed.split_once(' ') {
        (d, Some(t.get(..5).unwrap_or(t)))
    } else {
        (trimmed.get(..10).unwrap_or(trimmed), None)
    }
}

fn format_event_when(ev: &CalendarEventData) -> String {
    let (s_day, s_time) = split_event_date_time(&ev.event_date);
    let end_raw = ev.end_date.as_deref().filter(|s| !s.trim().is_empty());
    match (ev.all_day, end_raw) {
        (true, Some(er)) => {
            let (e_day, _) = split_event_date_time(er);
            if e_day > s_day {
                format!("{s_day} → {e_day} (Cały dzień)")
            } else {
                format!("{s_day} (Cały dzień)")
            }
        }
        (true, None) => format!("{s_day} (Cały dzień)"),
        (false, Some(er)) => {
            let (e_day, e_time) = split_event_date_time(er);
            let st = s_time.unwrap_or("00:00");
            let et = e_time.unwrap_or("23:59");
            if e_day == s_day {
                format!("{s_day} • {st}–{et}")
            } else {
                format!("{s_day} {st} → {e_day} {et}")
            }
        }
        (false, None) => {
            if let Some(st) = s_time {
                format!("{s_day} • {st}")
            } else {
                s_day.to_string()
            }
        }
    }
}

fn render_live_event(raw: &str, provider: Option<&dyn NvtLiveDataProvider>) -> String {
    let (query_raw, custom_alias) = if let Some((q, a)) = raw.split_once('|') {
        (q.trim(), Some(a.trim()))
    } else {
        (raw.trim(), None)
    };
    let p_map = parse_widget_params(query_raw);
    let lookup_query = p_map
        .get("id")
        .or_else(|| p_map.get("event"))
        .or_else(|| p_map.get("title"))
        .map(|s| s.as_str())
        .unwrap_or(query_raw)
        .trim();

    if let Some(prov) = provider {
        if let Some(ev) = prov.get_calendar_event(lookup_query) {
            let title_display = custom_alias
                .filter(|a| !a.is_empty())
                .unwrap_or(&ev.title);
            let when_text = format_event_when(&ev);
            let safe_color = resolve_nvt_color(&ev.color);
            let loc_html = if !ev.location.trim().is_empty() {
                format!(
                    "<span class=\"nvt-event-chip-loc\">{}</span>",
                    html_escape(ev.location.trim())
                )
            } else {
                String::new()
            };
            let title_attr = if !ev.description.trim().is_empty() {
                format!("{when_text} — {}", ev.description.trim())
            } else {
                when_text.clone()
            };
            let ev_id_esc = html_escape(&ev.id);
            let short_esc = html_escape(ev.short_id.as_deref().unwrap_or(""));
            let date_esc = html_escape(&ev.event_date);
            let title_esc = html_escape(title_display);
            let when_esc = html_escape(&when_text);
            let attr_esc = html_escape(&title_attr);

            return format!(
                "<span class=\"nvt-event-chip\" data-event-id=\"{ev_id_esc}\" data-short-id=\"{short_esc}\" data-event-date=\"{date_esc}\" title=\"{attr_esc}\" style=\"--nvt-event-color: {safe_color};\">\
                    <span class=\"nvt-event-chip-dot\"></span>\
                    <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-event-chip-icon\"><path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/></svg>\
                    <span class=\"nvt-event-chip-title\">{title_esc}</span>\
                    <span class=\"nvt-event-chip-when\">{when_esc}</span>\
                    {loc_html}\
                </span>"
            );
        }
    }

    let fallback_text = custom_alias
        .filter(|a| !a.is_empty())
        .unwrap_or(lookup_query);
    let q_esc = html_escape(lookup_query);
    let text_esc = html_escape(fallback_text);
    format!(
        "<span class=\"nvt-event-chip nvt-event-chip-unresolved\" data-event-query=\"{q_esc}\" title=\"Wydarzenie kalendarza: {q_esc}\">\
            <svg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"nvt-event-chip-icon\"><path d=\"M8 2v4\"/><path d=\"M16 2v4\"/><rect width=\"18\" height=\"18\" x=\"3\" y=\"4\" rx=\"2\"/><path d=\"M3 10h18\"/></svg>\
            <span class=\"nvt-event-chip-title\">@event: {text_esc}</span>\
        </span>"
    )
}

pub fn render_calendar_widget_with_provider(
    params: &HashMap<String, String>,
    provider: Option<&dyn NvtLiveDataProvider>,
    project_id: Option<&str>,
) -> String {
    let title = params
        .get("title")
        .cloned()
        .unwrap_or_else(|| "Nadchodzący harmonogram".to_string());
    let days: i64 = params
        .get("days")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(14)
        .clamp(1, 90);
    let limit: usize = params
        .get("limit")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(8)
        .clamp(1, 50);

    let today = chrono::Local::now().naive_local().date();
    let start_day = params
        .get("from")
        .filter(|s| s.len() >= 10)
        .map(|s| s[..10].to_string())
        .unwrap_or_else(|| today.format("%Y-%m-%d").to_string());
    let end_day = params
        .get("to")
        .filter(|s| s.len() >= 10)
        .map(|s| s[..10].to_string())
        .unwrap_or_else(|| (today + chrono::Duration::days(days)).format("%Y-%m-%d").to_string());

    let proj_filter: Option<&str> = match params.get("project").map(|s| s.trim()) {
        Some("all") | Some("*") => None,
        Some("current") | None => project_id,
        Some(custom) => Some(custom),
    };

    let events = if let Some(prov) = provider {
        prov.list_calendar_events(&start_day, &end_day, proj_filter)
    } else {
        Vec::new()
    };

    let title_esc = html_escape(&title);
    let range_esc = html_escape(&format!("{start_day} → {end_day}"));

    if events.is_empty() {
        return format!(
            "<div class=\"nvt-widget nvt-widget-calendar\" data-widget=\"calendar\">\
                <div class=\"nvt-widget-header\">\
                    <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                    <span class=\"nvt-badge\">{range_esc}</span>\
                </div>\
                <div class=\"nvt-widget-placeholder\">\
                    <span>Brak zaplanowanych wydarzeń w wybranym oknie czasowym.</span>\
                </div>\
            </div>",
            Renderer::render_icon_svg("calendar")
        );
    }

    let items_html: String = events
        .iter()
        .take(limit)
        .map(|ev| {
            let color = resolve_nvt_color(&ev.color);
            let when = format_event_when(ev);
            let ev_id_esc = html_escape(&ev.id);
            let ev_date_esc = html_escape(&ev.event_date);
            let title_i_esc = html_escape(&ev.title);
            let when_i_esc = html_escape(&when);
            let short_badge = ev
                .short_id
                .as_deref()
                .map(|s| format!("<span class=\"nvt-cal-row-id\">@{}</span>", html_escape(s)))
                .unwrap_or_default();
            let loc_badge = if !ev.location.trim().is_empty() {
                format!("<span class=\"nvt-cal-row-loc\">{}</span>", html_escape(ev.location.trim()))
            } else {
                String::new()
            };

            format!(
                "<div class=\"nvt-cal-row\" data-event-id=\"{ev_id_esc}\" data-event-date=\"{ev_date_esc}\">\
                    <span class=\"nvt-cal-row-bar\" style=\"background: {color};\"></span>\
                    <div class=\"nvt-cal-row-main\">\
                        <div class=\"nvt-cal-row-top\">\
                            <span class=\"nvt-cal-row-title\">{title_i_esc}</span>\
                            {short_badge}\
                        </div>\
                        <div class=\"nvt-cal-row-meta\">\
                            <span class=\"nvt-cal-row-when\">{when_i_esc}</span>\
                            {loc_badge}\
                        </div>\
                    </div>\
                </div>"
            )
        })
        .collect();

    let count = events.len().min(limit);
    format!(
        "<div class=\"nvt-widget nvt-widget-calendar\" data-widget=\"calendar\">\
            <div class=\"nvt-widget-header\">\
                <span class=\"nvt-widget-title\">{} {title_esc}</span>\
                <span class=\"nvt-badge\">{count} wydarzeń • {range_esc}</span>\
            </div>\
            <div class=\"nvt-cal-list\">{items_html}</div>\
        </div>",
        Renderer::render_icon_svg("calendar")
    )
}

pub fn resolve_nvt_color_class(c: &str) -> &'static str {
    let trimmed = c.trim().trim_matches('"').trim_matches('\'').to_lowercase();
    match trimmed.as_str() {
        "cyan" | "sky" | "teal" | "#38bdf8" | "#06b6d4" | "#22d3ee" | "#14b8a6" => "nvt-color-cyan",
        "emerald" | "green" | "lime" | "#10b981" | "#34d399" | "#4ade80" | "#84cc16" => "nvt-color-emerald",
        "amber" | "yellow" | "orange" | "#fbbf24" | "#f59e0b" => "nvt-color-amber",
        "rose" | "red" | "pink" | "#f43f5e" | "#ef4444" | "#fb7185" => "nvt-color-rose",
        "blue" | "#60a5fa" | "#3b82f6" | "#93c5fd" => "nvt-color-blue",
        "indigo" | "#818cf8" | "#6366f1" | "#c0c1ff" => "nvt-color-indigo",
        "purple" | "violet" | "fuchsia" | "#a855f7" | "#8b5cf6" | "#c084fc" | "#d946ef" => "nvt-color-violet",
        "slate" | "gray" | "grey" | "#94a3b8" => "nvt-color-slate",
        "zinc" | "white" | "#f8fafc" | "#ffffff" => "nvt-color-white",
        _ => "nvt-color-custom",
    }
}

pub fn resolve_nvt_color(c: &str) -> String {
    let trimmed = c.trim().trim_matches('"').trim_matches('\'');
    match trimmed.to_lowercase().as_str() {
        "cyan" | "sky" => "#38bdf8".to_string(),
        "emerald" | "green" => "#10b981".to_string(),
        "amber" | "yellow" => "#fbbf24".to_string(),
        "orange" => "#f59e0b".to_string(),
        "blue" => "#60a5fa".to_string(),
        "indigo" | "purple" | "violet" => "#818cf8".to_string(),
        "rose" | "red" | "pink" => "#f43f5e".to_string(),
        "teal" => "#14b8a6".to_string(),
        "lime" => "#84cc16".to_string(),
        "fuchsia" => "#d946ef".to_string(),
        "slate" | "gray" | "grey" => "#94a3b8".to_string(),
        "zinc" | "white" => "#f8fafc".to_string(),
        other => {
            let is_safe = other
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || "#(),.% -".contains(ch));
            if !is_safe {
                return "inherit".to_string();
            }
            if other.starts_with('#') || other.starts_with("rgb") || other.starts_with("hsl") || other.starts_with("var(") {
                other.to_string()
            } else {
                format!("#{other}")
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_html_escape_quotes_and_entities() {
        let input = r#"Hello <world> & "friends" and 'colleagues'"#;
        let escaped = html_escape(input);
        assert_eq!(
            escaped,
            "Hello &lt;world&gt; &amp; &quot;friends&quot; and &#39;colleagues&#39;"
        );
    }

    #[test]
    fn test_safe_url_blocks_javascript() {
        assert_eq!(safe_url("javascript:alert(1)"), "#");
        assert_eq!(safe_url("JAVASCRIPT:alert(document.cookie)"), "#");
        assert_eq!(safe_url("vbscript:msgbox(1)"), "#");
        assert_eq!(safe_url("data:text/html,<script>alert(1)</script>"), "#");
        assert_eq!(safe_url("https://example.com/pic.png"), "https://example.com/pic.png");
        assert_eq!(safe_url("assets/icons/logo.svg"), "assets/icons/logo.svg");
    }

    #[test]
    fn test_safe_css_color() {
        assert_eq!(resolve_nvt_color("blue"), "#60a5fa");
        assert_eq!(resolve_nvt_color("#ff0000"), "#ff0000");
        assert_eq!(resolve_nvt_color("rgb(10, 20, 30)"), "rgb(10, 20, 30)");
        assert_eq!(resolve_nvt_color("red; background: url(javascript:evil())"), "inherit");
        assert_eq!(resolve_nvt_color(r#"red"><script>alert(1)</script>"#), "inherit");
    }

    #[test]
    fn test_image_xss_protection() {
        let mut p_map = HashMap::new();
        p_map.insert("src".to_string(), "javascript:alert(1)".to_string());
        p_map.insert("alt".to_string(), r#"x" onerror="alert(1)"#.to_string());
        let output = render_image(&p_map, "");
        assert!(!output.contains("onerror=\"alert(1)\""));
        assert!(output.contains("alt=\"x&quot; onerror=&quot;alert(1)\""));
        assert!(output.contains("src=\"#\""));
    }

    #[test]
    fn test_task_list_widget_fallback_without_db() {
        let mut lexer = super::super::lexer::Lexer::new("task_list{filter=incomplete, title=\"Moje zadania\"}");
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-widget-task-list"));
        assert!(html.contains("Moje zadania"));
        assert!(html.contains("lucide-nvt-icon"));
        assert!(html.contains("nvt-widget-placeholder"));
        assert!(!html.contains("📊"));
    }

    #[test]
    fn test_kanban_widget_fallback_without_db() {
        let mut lexer = super::super::lexer::Lexer::new("kanban{title=\"Tablica Demo\"}");
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-widget-kanban-embed"));
        assert!(html.contains("Tablica Demo"));
        assert!(html.contains("lucide-nvt-icon"));
        assert!(html.contains("nvt-widget-placeholder"));
        assert!(!html.contains("📌"));
        assert!(!html.contains("Konfiguracja bazy SQLite"));
    }

    #[test]
    fn test_task_list_and_kanban_sprint_sort_and_actions() {
        use super::super::live_data::{KanbanCardPreviewData, KanbanColumnPreviewData, TaskListItemData};
        use std::sync::Mutex;

        struct MockProvider {
            captured_sprint: Mutex<Option<String>>,
            captured_sort: Mutex<Option<String>>,
        }

        impl NvtLiveDataProvider for MockProvider {
            fn query_task_list_ext(
                &self,
                _query: &TaskListQuery<'_>,
                opts: &TaskWidgetOptions<'_>,
            ) -> Vec<TaskListItemData> {
                *self.captured_sprint.lock().unwrap() = opts.sprint.map(str::to_string);
                *self.captured_sort.lock().unwrap() = opts.sort.map(str::to_string);
                vec![
                    TaskListItemData {
                        id: "t-low".to_string(),
                        short_id: "l1".to_string(),
                        title: "Low Soon".to_string(),
                        priority: "low".to_string(),
                        due_date: Some("2026-01-01".to_string()),
                        is_done: false,
                        is_active: false,
                        column_name: "To Do".to_string(),
                        column_color: "#6366f1".to_string(),
                    },
                    TaskListItemData {
                        id: "t-crit".to_string(),
                        short_id: "c1".to_string(),
                        title: "Critical Later".to_string(),
                        priority: "critical".to_string(),
                        due_date: Some("2026-12-31".to_string()),
                        is_done: false,
                        is_active: false,
                        column_name: "To Do".to_string(),
                        column_color: "#6366f1".to_string(),
                    },
                ]
            }

            fn query_kanban_board_ext(
                &self,
                _project_id: &str,
                _group: Option<&str>,
                _limit: usize,
                opts: &TaskWidgetOptions<'_>,
            ) -> Vec<KanbanColumnPreviewData> {
                *self.captured_sprint.lock().unwrap() = opts.sprint.map(str::to_string);
                *self.captured_sort.lock().unwrap() = opts.sort.map(str::to_string);
                vec![KanbanColumnPreviewData {
                    id: "col-1".to_string(),
                    name: "To Do".to_string(),
                    color: "#6366f1".to_string(),
                    is_done: false,
                    total_count: 2,
                    cards: vec![
                        KanbanCardPreviewData {
                            id: "k-low".to_string(),
                            short_id: "kl".to_string(),
                            column_id: "col-1".to_string(),
                            title: "Kanban Low".to_string(),
                            priority: "low".to_string(),
                            due_date: Some("2026-01-01".to_string()),
                            is_active: false,
                            is_done: false,
                        },
                        KanbanCardPreviewData {
                            id: "k-high".to_string(),
                            short_id: "kh".to_string(),
                            column_id: "col-1".to_string(),
                            title: "Kanban High".to_string(),
                            priority: "high".to_string(),
                            due_date: Some("2026-12-31".to_string()),
                            is_active: false,
                            is_done: false,
                        },
                    ],
                }]
            }
        }

        let provider = MockProvider {
            captured_sprint: Mutex::new(None),
            captured_sort: Mutex::new(None),
        };

        // 1. task_list with sprint=active, sort=priority
        let mut lexer = super::super::lexer::Lexer::new("task_list{sprint=active, sort=priority}");
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html = Renderer::render_with_provider(&ast, Some(&provider), Some("proj-1"));

        assert_eq!(provider.captured_sprint.lock().unwrap().as_deref(), Some("active"));
        assert_eq!(provider.captured_sort.lock().unwrap().as_deref(), Some("priority"));
        assert!(html.contains("data-sprint=\"active\""));
        assert!(html.contains("data-sort=\"priority\""));
        assert!(html.contains("data-nvt-action=\"open-task\""));
        assert!(html.contains("data-nvt-action=\"toggle-task\""));
        assert!(html.contains("data-task-id=\"t-crit\""));
        assert!(html.find("Critical Later").unwrap() < html.find("Low Soon").unwrap());

        // 2. task_list with sort=due_date
        let mut lexer_due = super::super::lexer::Lexer::new("task_list{sort=due_date}");
        let ast_due = super::super::parser::Parser::parse(lexer_due.tokenize());
        let html_due = Renderer::render_with_provider(&ast_due, Some(&provider), Some("proj-1"));
        assert!(html_due.find("Low Soon").unwrap() < html_due.find("Critical Later").unwrap());

        // 3. kanban with sprint=active, sort=priority
        let mut lexer_k = super::super::lexer::Lexer::new("kanban{sprint=active, sort=priority}");
        let ast_k = super::super::parser::Parser::parse(lexer_k.tokenize());
        let html_k = Renderer::render_with_provider(&ast_k, Some(&provider), Some("proj-1"));

        assert_eq!(provider.captured_sprint.lock().unwrap().as_deref(), Some("active"));
        assert_eq!(provider.captured_sort.lock().unwrap().as_deref(), Some("priority"));
        assert!(html_k.contains("data-sprint=\"active\""));
        assert!(html_k.contains("data-sort=\"priority\""));
        assert!(html_k.contains("data-nvt-action=\"open-task\""));
        assert!(html_k.contains("data-nvt-action=\"toggle-task\""));
        assert!(html_k.find("Kanban High").unwrap() < html_k.find("Kanban Low").unwrap());
    }

    #[test]
    fn test_decision_and_proposal_directives_render() {
        let decision_src = "decision{status=accepted, owner=Damian, label=\"ADR-010: Single Writer\"}\nUżywamy jednego połączenia write SQLite.\ndecision{}";
        let mut lexer = super::super::lexer::Lexer::new(decision_src);
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html = Renderer::render(&ast);
        assert!(html.contains("nvt-decision-card"));
        assert!(html.contains("nvt-decision-status--accepted"));
        assert!(html.contains("Zaakceptowano"));
        assert!(html.contains("Owner: Damian"));
        assert!(html.contains("ADR-010: Single Writer"));

        let rejected_src = "decision{status=rejected}\nPorzucony pomysł.\n}";
        let mut lexer_r = super::super::lexer::Lexer::new(rejected_src);
        let html_r = Renderer::render(&super::super::parser::Parser::parse(lexer_r.tokenize()));
        assert!(html_r.contains("nvt-decision-status--rejected"));
        assert!(html_r.contains("Odrzucono"));

        let proposal_src = "proposal{action=create_tasks, label=\"Zadania ze spotkania\"}\n- Zaprojektować API\n- Dopisać testy E2E\nproposal{}";
        let mut lexer_p = super::super::lexer::Lexer::new(proposal_src);
        let html_p = Renderer::render(&super::super::parser::Parser::parse(lexer_p.tokenize()));
        assert!(html_p.contains("nvt-proposal-card"));
        assert!(html_p.contains("data-nvt-action=\"apply-proposal\""));
        assert!(html_p.contains("data-proposal-action=\"create_tasks\""));
        assert!(html_p.contains("Zaprojektować API"));
        assert!(html_p.contains("Dopisać testy E2E"));
        assert!(html_p.contains("Zastosuj propozycję (2)"));
    }

    #[test]
    fn test_svg_defs_ids_are_unique_and_deterministic_per_render() {
        let src = "\
bar_graph{title=\"A\", values=10,20,30}

bar_graph{title=\"B\", values=5,15,25}

circle_graph{done=5, in_progress=2, todo=3}

circle_graph{done=8, in_progress=1, todo=1}

burndown{sprint=\"Sprint 1\", values=10,5,0}

burndown{sprint=\"Sprint 1\", values=20,10,0}

velocity{values=10,20}

velocity{values=30,40}
";
        let mut lexer = super::super::lexer::Lexer::new(src);
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html1 = Renderer::render(&ast);
        let html2 = Renderer::render(&ast);

        // Deterministic across render passes
        assert_eq!(html1, html2);

        // Distinct gradient/filter IDs and matching url(#...) refs for every widget instance
        let expected_ids = [
            "nvtBarGrad-0",
            "nvtBarShadow-0",
            "nvtBarGrad-1",
            "nvtBarShadow-1",
            "donutDoneGrad-2",
            "donutProgGrad-2",
            "donutGlow-2",
            "donutDoneGrad-3",
            "donutProgGrad-3",
            "donutGlow-3",
            "burnGrad_sprint-1-4",
            "burnGlow_sprint-1-4",
            "burnGrad_sprint-1-5",
            "burnGlow_sprint-1-5",
            "veloGrad-6",
            "veloGlow-6",
            "veloGrad-7",
            "veloGlow-7",
        ];
        for id in expected_ids {
            let def_marker = format!("id=\"{id}\"");
            assert_eq!(
                html1.matches(&def_marker).count(),
                1,
                "Expected exactly one definition for {id}"
            );
            let url_marker = format!("url(#{id})");
            assert!(
                html1.contains(&url_marker),
                "Expected url reference for {id}"
            );
        }

        // Legacy un-suffixed IDs must not appear
        assert!(!html1.contains("id=\"nvtBarGrad\""));
        assert!(!html1.contains("id=\"nvtBarShadow\""));
        assert!(!html1.contains("id=\"donutDoneGrad\""));
        assert!(!html1.contains("id=\"donutProgGrad\""));
        assert!(!html1.contains("id=\"donutGlow\""));
        assert!(!html1.contains("id=\"veloGrad\""));
        assert!(!html1.contains("id=\"veloGlow\""));
    }

    #[test]
    fn test_module_header_uses_lucide_svgs_without_legacy_emojis() {
        let src = "module{mod: Noven.Core | spec: 2.4.0 | status: Active | arch: Rust | author: Damian | info_only | custom: value}";
        let mut lexer = super::super::lexer::Lexer::new(src);
        let ast = super::super::parser::Parser::parse(lexer.tokenize());
        let html = Renderer::render(&ast);

        assert!(html.contains("class=\"nvt-module-header\""));
        assert!(html.contains("lucide-nvt-icon"));
        assert!(html.matches("<svg").count() >= 6);
        assert!(html.contains("nvt-module-chip-primary"));
        assert!(html.contains("nvt-module-chip-spec"));
        assert!(html.contains("nvt-module-chip-status"));
        assert!(html.contains("nvt-module-chip-arch"));
        assert!(html.contains("nvt-module-chip-author"));
        assert!(html.contains("nvt-module-chip-default"));

        for emoji in ["📦", "⚡", "🖥️", "👤", "🏷️"] {
            assert!(!html.contains(emoji), "Unexpected legacy emoji {emoji} in ModuleHeader");
        }
    }
}

