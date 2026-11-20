use super::ast::AstNode;
use super::tokens::Token;
use super::table_parser::TableParser;

pub struct Parser;

impl Parser {
    pub fn parse(tokens: Vec<Token>) -> AstNode {
        let mut nodes = Vec::new();
        let mut current_bullet_items: Vec<(usize, String)> = Vec::new();
        let mut current_enum_items: Vec<(usize, u32, String)> = Vec::new();
        let mut current_paragraph: Vec<AstNode> = Vec::new();
        let mut consecutive_newlines: usize = 0;
        let mut pending_newline_space = false;

        let flush_lists = |nodes: &mut Vec<AstNode>,
                           bullet_items: &mut Vec<(usize, String)>,
                           enum_items: &mut Vec<(usize, u32, String)>| {
            if !bullet_items.is_empty() {
                let base_indent = bullet_items.first().map(|(i, _)| *i).unwrap_or(0);
                let mut idx = 0;
                let list_items = parse_list_items(bullet_items, &mut idx, base_indent);
                nodes.push(AstNode::List(list_items));
                bullet_items.clear();
            }
            if !enum_items.is_empty() {
                let base_indent = enum_items.first().map(|(i, _, _)| *i).unwrap_or(0);
                let mut idx = 0;
                let list_items = parse_enum_items(enum_items, &mut idx, base_indent);
                nodes.push(AstNode::EnumList(list_items));
                enum_items.clear();
            }
        };

        let flush_paragraph = |nodes: &mut Vec<AstNode>,
                               paragraph: &mut Vec<AstNode>,
                               pending_space: &mut bool| {
            if !paragraph.is_empty() {
                nodes.push(AstNode::Paragraph(std::mem::take(paragraph)));
            }
            *pending_space = false;
        };

        for token in tokens {
            if matches!(token, Token::Newline) {
                consecutive_newlines += 1;
                if !current_paragraph.is_empty() {
                    if consecutive_newlines >= 2 {
                        flush_paragraph(&mut nodes, &mut current_paragraph, &mut pending_newline_space);
                    } else {
                        pending_newline_space = true;
                    }
                }
                continue;
            }
            if matches!(token, Token::Eof) {
                break;
            }
            consecutive_newlines = 0;

            match token {
                Token::Text(_)
                | Token::LineBreak
                | Token::Bold(_)
                | Token::Italic(_)
                | Token::Strikethrough(_)
                | Token::Underline(_)
                | Token::SizePlus(_, _)
                | Token::SizeMinus(_, _)
                | Token::InlineCode(_)
                | Token::ColoredText { .. }
                | Token::PointLink(_)
                | Token::LiveEvent(_) => {
                    flush_lists(&mut nodes, &mut current_bullet_items, &mut current_enum_items);
                    let inline_nodes = match token {
                        Token::Text(content) => vec![AstNode::Text(content)],
                        Token::LineBreak => vec![AstNode::LineBreak],
                        Token::Bold(c) => vec![AstNode::Bold(Self::parse_inline(&c))],
                        Token::Italic(c) => vec![AstNode::Italic(Self::parse_inline(&c))],
                        Token::Strikethrough(c) => vec![AstNode::Strikethrough(Self::parse_inline(&c))],
                        Token::Underline(c) => vec![AstNode::Underline(Self::parse_inline(&c))],
                        Token::SizePlus(lvl, c) => vec![AstNode::SizePlus(lvl, Self::parse_inline(&c))],
                        Token::SizeMinus(lvl, c) => vec![AstNode::SizeMinus(lvl, Self::parse_inline(&c))],
                        Token::InlineCode(c) => vec![AstNode::InlineCode(c)],
                        Token::ColoredText { color, content } => vec![AstNode::ColoredText {
                            color,
                            content: Self::parse_inline(&content),
                        }],
                        Token::PointLink(slug) => vec![AstNode::PointLink(slug)],
                        Token::LiveEvent(query) => vec![AstNode::LiveEvent(query)],
                        _ => Vec::new(),
                    };
                    append_inline_nodes(&mut current_paragraph, inline_nodes, &mut pending_newline_space);
                }
                Token::ListItem { indent, content } => {
                    flush_paragraph(&mut nodes, &mut current_paragraph, &mut pending_newline_space);
                    if !current_enum_items.is_empty() {
                        let base_indent = current_enum_items.first().map(|(i, _, _)| *i).unwrap_or(0);
                        let mut idx = 0;
                        let list_items = parse_enum_items(&current_enum_items, &mut idx, base_indent);
                        nodes.push(AstNode::EnumList(list_items));
                        current_enum_items.clear();
                    }
                    current_bullet_items.push((indent, content));
                }
                Token::EnumItem { indent, num, content } => {
                    flush_paragraph(&mut nodes, &mut current_paragraph, &mut pending_newline_space);
                    if !current_bullet_items.is_empty() {
                        let base_indent = current_bullet_items.first().map(|(i, _)| *i).unwrap_or(0);
                        let mut idx = 0;
                        let list_items = parse_list_items(&current_bullet_items, &mut idx, base_indent);
                        nodes.push(AstNode::List(list_items));
                        current_bullet_items.clear();
                    }
                    current_enum_items.push((indent, num, content));
                }
                other => {
                    flush_lists(&mut nodes, &mut current_bullet_items, &mut current_enum_items);
                    flush_paragraph(&mut nodes, &mut current_paragraph, &mut pending_newline_space);

                    match other {
                        Token::Heading(level, content, custom_id) => {
                            let slug = custom_id.clone().unwrap_or_else(|| generate_slug(&content));
                            nodes.push(AstNode::Heading {
                                level,
                                slug,
                                custom_id,
                                content: Self::parse_inline(&content),
                            });
                        }
                        Token::Checkbox { indent, state, content, task_annotation } => {
                            let task_id = task_annotation.as_ref().and_then(|t| t.id.clone());
                            let is_live_task = task_annotation.is_some();
                            nodes.push(AstNode::Checkbox {
                                indent,
                                state,
                                content: Self::parse_inline(&content),
                                task_id,
                                is_live_task,
                            });
                        }
                        Token::Table { options, rows } => {
                            let parsed_rows = TableParser::parse_table(rows, &options);
                            nodes.push(AstNode::Table {
                                options,
                                rows: parsed_rows,
                            });
                        }
                        Token::Callout { kind, options, content } => {
                            let callout_opts = super::options::parse_callout_options(&options);
                            let title = if let Some(ref label) = callout_opts.label {
                                label.clone()
                            } else {
                                match kind.as_str() {
                                    "note" => "Notatka".to_string(),
                                    "warn" => "Ostrzeżenie".to_string(),
                                    "error" => "Błąd / Ważne".to_string(),
                                    "tip" => "Wskazówka".to_string(),
                                    "box" => "Box".to_string(),
                                    _ => "Informacja".to_string(),
                                }
                            };
                            let mut inner_lexer = super::lexer::Lexer::new(&content);
                            let inner_tokens = inner_lexer.tokenize();
                            let inner_doc = Self::parse(inner_tokens);
                            let children = match inner_doc {
                                AstNode::Document(ch) => ch,
                                other => vec![other],
                            };
                            nodes.push(AstNode::Callout {
                                kind,
                                title,
                                options,
                                content: children,
                            });
                        }
                        Token::LiveWidget { widget_type, params } => {
                            nodes.push(AstNode::LiveWidget {
                                widget_type,
                                params,
                            });
                        }
                        Token::HorizontalRule(params) => {
                            nodes.push(AstNode::HorizontalRule(params));
                        }
                        Token::VerticalRule(params) => {
                            nodes.push(AstNode::VerticalRule(params));
                        }
                        Token::CodeBlock(lang, code) => {
                            nodes.push(AstNode::CodeBlock(lang, code));
                        }
                        Token::RawBlock(code) => {
                            nodes.push(AstNode::RawBlock(code));
                        }
                        Token::TextAlign { align, content } => {
                            let mut lexer = super::lexer::Lexer::new(&content);
                            let inner_tokens = lexer.tokenize();
                            let inner_ast = match Parser::parse(inner_tokens) {
                                AstNode::Document(children) => children,
                                other => vec![other],
                            };
                            nodes.push(AstNode::TextAlign { align, content: inner_ast });
                        }
                        Token::MermaidBlock(code) => nodes.push(AstNode::MermaidBlock(code)),
                        Token::ModuleHeader(content) => nodes.push(AstNode::ModuleHeader(content)),
                        Token::FontBase(size) => nodes.push(AstNode::FontBase(size)),
                        _ => {}
                    }
                }
            }
        }

        flush_lists(&mut nodes, &mut current_bullet_items, &mut current_enum_items);
        flush_paragraph(&mut nodes, &mut current_paragraph, &mut pending_newline_space);
        AstNode::Document(nodes)
    }

    pub fn parse_inline(text: &str) -> Vec<AstNode> {
        let mut lexer = super::lexer::Lexer::new(text);
        let tokens = lexer.tokenize();
        let mut nodes = Vec::new();
        let mut pending_newline_space = false;

        for t in tokens {
            if matches!(t, Token::Newline) {
                if !nodes.is_empty() {
                    pending_newline_space = true;
                }
                continue;
            }
            let chunk = match t {
                Token::Text(c) => vec![AstNode::Text(c)],
                Token::LineBreak => vec![AstNode::LineBreak],
                Token::Bold(c) => vec![AstNode::Bold(Self::parse_inline(&c))],
                Token::Italic(c) => vec![AstNode::Italic(Self::parse_inline(&c))],
                Token::Strikethrough(c) => vec![AstNode::Strikethrough(Self::parse_inline(&c))],
                Token::Underline(c) => vec![AstNode::Underline(Self::parse_inline(&c))],
                Token::SizePlus(lvl, c) => vec![AstNode::SizePlus(lvl, Self::parse_inline(&c))],
                Token::SizeMinus(lvl, c) => vec![AstNode::SizeMinus(lvl, Self::parse_inline(&c))],
                Token::InlineCode(c) => vec![AstNode::InlineCode(c)],
                Token::PointLink(slug) => vec![AstNode::PointLink(slug)],
                Token::LiveEvent(query) => vec![AstNode::LiveEvent(query)],
                Token::LiveWidget { widget_type, params } => vec![AstNode::LiveWidget { widget_type, params }],
                Token::VerticalRule(params) => vec![AstNode::VerticalRule(params)],
                Token::ColoredText { color, content } => vec![AstNode::ColoredText { color, content: Self::parse_inline(&content) }],
                Token::TextAlign { align, content } => vec![AstNode::TextAlign { align, content: Self::parse_inline(&content) }],
                Token::MermaidBlock(code) => vec![AstNode::MermaidBlock(code)],
                _ => Vec::new(),
            };
            append_inline_nodes(&mut nodes, chunk, &mut pending_newline_space);
        }
        nodes
    }
}

fn ends_with_whitespace_or_break(node: Option<&AstNode>) -> bool {
    match node {
        Some(AstNode::LineBreak) => true,
        Some(AstNode::Text(s)) => s.chars().next_back().is_some_and(|c| c.is_whitespace()),
        _ => false,
    }
}

fn starts_with_whitespace_or_break(node: Option<&AstNode>) -> bool {
    match node {
        Some(AstNode::LineBreak) => true,
        Some(AstNode::Text(s)) => s.chars().next().is_some_and(|c| c.is_whitespace()),
        _ => false,
    }
}

fn append_inline_nodes(
    target: &mut Vec<AstNode>,
    mut incoming: Vec<AstNode>,
    pending_newline_space: &mut bool,
) {
    if incoming.is_empty() {
        return;
    }
    if *pending_newline_space
        && !target.is_empty()
        && !ends_with_whitespace_or_break(target.last())
        && !starts_with_whitespace_or_break(incoming.first())
    {
        if let Some(AstNode::Text(last_text)) = target.last_mut() {
            last_text.push(' ');
        } else {
            target.push(AstNode::Text(" ".to_string()));
        }
    }
    *pending_newline_space = false;

    for node in incoming.drain(..) {
        if let (Some(AstNode::Text(last_text)), AstNode::Text(next_text)) = (target.last_mut(), &node) {
            last_text.push_str(next_text);
        } else {
            target.push(node);
        }
    }
}

fn parse_list_items(
    items: &[(usize, String)],
    current_idx: &mut usize,
    current_indent: usize,
) -> Vec<AstNode> {
    let mut list = Vec::new();
    while *current_idx < items.len() {
        let (indent, ref content) = items[*current_idx];
        if indent < current_indent {
            break;
        }
        if indent > current_indent {
            let sublist = parse_list_items(items, current_idx, indent);
            if let Some(AstNode::ListItem(ref mut children)) = list.last_mut() {
                children.push(AstNode::List(sublist));
            } else {
                list.push(AstNode::List(sublist));
            }
            continue;
        }
        let mut inline_nodes = Parser::parse_inline(content);
        *current_idx += 1;
        if *current_idx < items.len() && items[*current_idx].0 > indent {
            let next_indent = items[*current_idx].0;
            let sublist = parse_list_items(items, current_idx, next_indent);
            inline_nodes.push(AstNode::List(sublist));
        }
        list.push(AstNode::ListItem(inline_nodes));
    }
    list
}

fn parse_enum_items(
    items: &[(usize, u32, String)],
    current_idx: &mut usize,
    current_indent: usize,
) -> Vec<AstNode> {
    let mut list = Vec::new();
    while *current_idx < items.len() {
        let (indent, num, ref content) = items[*current_idx];
        if indent < current_indent {
            break;
        }
        if indent > current_indent {
            let sublist = parse_enum_items(items, current_idx, indent);
            if let Some(AstNode::EnumItem(_, ref mut children)) = list.last_mut() {
                children.push(AstNode::EnumList(sublist));
            } else {
                list.push(AstNode::EnumList(sublist));
            }
            continue;
        }
        let mut inline_nodes = Parser::parse_inline(content);
        *current_idx += 1;
        if *current_idx < items.len() && items[*current_idx].0 > indent {
            let next_indent = items[*current_idx].0;
            let sublist = parse_enum_items(items, current_idx, next_indent);
            inline_nodes.push(AstNode::EnumList(sublist));
        }
        list.push(AstNode::EnumItem(num, inline_nodes));
    }
    list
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::nvt_parser::lexer::Lexer;
    use crate::nvt_parser::renderer::Renderer;

    #[test]
    fn test_table_parsing_with_spans() {
        let input = "table{border=1}\n[!Przedmiot! | !Poniedziałek! | !Wtorek!]\n[Matematyka  | 8:00-9:30      | —       ]\n[Fizyka v    | 10:00 |>       |>        ]\n[|^          | —              | 12:00   ]\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);
        eprintln!("RENDERED HTML:\n{}", html);

        assert!(html.contains("<table class=\"nvt-table\""));
        assert!(html.contains("<th"));
        assert!(html.contains("colspan=\"2\"") || html.contains("colspan=\"3\""));
        assert!(html.contains("rowspan=\"2\""));
        assert!(html.contains("Fizyka"));
    }

    #[test]
    fn test_callout_parsing() {
        let input = "note{\nTo jest ważna treść notatki.\n}\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-callout-note"));
        assert!(html.contains("To jest ważna treść notatki."));
    }

    #[test]
    fn test_checkbox_with_task_annotation() {
        let input = "+[] Zadanie testowe @task{id=uuid-123, column=\"To Do\", priority=high}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("data-task-id=\"uuid-123\""));
        assert!(html.contains("Zadanie testowe"));
        assert!(html.contains("nvt-task-badge"));
    }

    #[test]
    fn test_heading_and_formatting() {
        let input = "# Architektura Systemu @id{arch-sec}\n\nTekst *{pogrubiony}* i `kod`.";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("id=\"heading-arch-sec\""));
        assert!(html.contains("<strong>pogrubiony</strong>"));
        assert!(html.contains("<code>kod</code>"));
    }

    #[test]
    fn test_parse_full_demo_showcase() {
        let input = include_str!("../../../demo_showcase.nvt");
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        // 1. Sprawdź nagłówki i identyfikatory
        assert!(html.contains("id=\"heading-architektura-glowne\""));
        assert!(html.contains("id=\"heading-formatowanie-tekstu\""));

        // 2. Sprawdź formatowanie tekstu
        assert!(html.contains("<strong>Tekst mocno pogrubiony</strong>"));
        assert!(html.contains("<em>Pochylony tekst (kursywa)</em>"));
        assert!(html.contains("<del>Tekst przekreślony</del>"));
        assert!(html.contains("<u>Tekst z podkreśleniem</u>"));
        assert!(html.contains("<code>cargo test --lib nvt_parser</code>"));

        // 3. Sprawdź zadania i checkboxy
        assert!(html.contains("nvt-checkbox"));
        assert!(html.contains("nvt-task-badge"));

        // 4. Sprawdź tabelę ze scalaniem
        assert!(html.contains("<table"));
        assert!(html.contains("colspan="));
        assert!(html.contains("rowspan="));

        // 5. Sprawdź callouty
        assert!(html.contains("nvt-callout-note"));
        assert!(html.contains("nvt-callout-warn"));
        assert!(html.contains("nvt-callout-error"));
        assert!(html.contains("nvt-callout-tip"));
        assert!(html.contains("nvt-callout-box"));

        // 6. Sprawdź powiązania p{}
        assert!(html.contains("nvt-point-link"));
    }

    #[test]
    fn test_custom_box_with_label_and_styles() {
        let input = "box{label=\"Architektura Noven\", border=#6366f1, bg=#1e1b4b, icon=\"⚡\", color=\"#38bdf8\"}\nCustomowy box z własnymi stylami.\nbox{}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-callout-box"));
        assert!(html.contains("Architektura Noven"));
        assert!(html.contains("⚡"));
        assert!(html.contains("border: 1px solid #6366f1"));
        assert!(html.contains("background-color: #1e1b4b"));
        assert!(html.contains("style=\"color: #38bdf8\""));
        assert!(html.contains("Customowy box z własnymi stylami."));
    }

    #[test]
    fn test_vertical_rule_parsing() {
        let input = "Przed linią\n|||{height=120, margin=\"0 24px\", color=\"#6366f1\"}\nPo linii";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-vline-wrapper"));
        assert!(html.contains("height: 120px"));
        assert!(html.contains("margin: 0 24px"));
        assert!(html.contains("background-color: #6366f1"));
    }

    #[test]
    fn test_callout_with_nested_task() {
        let input = "tip{\n+[] tekst @task{column=\"To Do\", priority=medium}\n}\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-callout-tip"));
        assert!(html.contains("nvt-checkbox"));
        assert!(html.contains("tekst"));
        assert!(html.contains("Kanban"));
    }

    #[test]
    fn test_nested_bullet_lists() {
        let input = "- Punkt 1\n\t- Podpunkt 1.1\n\t\t- Podpodpunkt 1.1.1\n\t- Podpunkt 1.2\n- Punkt 2\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("Punkt 1"));
        assert!(html.contains("Podpunkt 1.1"));
        assert!(html.contains("Podpodpunkt 1.1.1"));
        assert!(html.contains("Podpunkt 1.2"));
        assert!(html.contains("Punkt 2"));
    }

    #[test]
    fn test_image_block_syntax() {
        let input = "image{src=\"https://example.com/arch.png\", width=480, height=240, margin=\"24px auto\", align=\"center\", alt=\"Schemat architektury\", caption=\"Rysunek 1: Architektura systemu Noven\"}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-image-wrapper"));
        assert!(html.contains("src=\"https://example.com/arch.png\""));
        assert!(html.contains("width: 480px;"));
        assert!(html.contains("height: 240px;"));
        assert!(html.contains("margin: 24px auto;"));
        assert!(html.contains("nvt-image-align-center"));
        assert!(html.contains("alt=\"Schemat architektury\""));
        assert!(html.contains("Rysunek 1: Architektura systemu Noven"));
    }

    #[test]
    fn test_image_scaling_and_margins() {
        let input = "img{src=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==\", scale=0.75, radius=16, border=\"#6366f1\", shadow=true, margin=\"10px 0\"}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-image-wrapper"));
        assert!(html.contains("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="));
        assert!(html.contains("max-width: 75.0%;"));
        assert!(html.contains("border-radius: 16px;"));
        assert!(html.contains("border: 1px solid #6366f1;"));
        assert!(html.contains("box-shadow:"));
        assert!(html.contains("margin: 10px 0;"));
    }

    #[test]
    fn test_markdown_image_with_nvt_attributes() {
        let input = "Oto schemat:\n![Logo Noven](https://noven.app/logo.png){width=320, margin=\"12px auto\", align=center}\nKoniec akapitu.";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-image-wrapper"));
        assert!(html.contains("src=\"https://noven.app/logo.png\""));
        assert!(html.contains("alt=\"Logo Noven\""));
        assert!(html.contains("width: 320px;"));
        assert!(html.contains("margin: 12px auto;"));
        assert!(html.contains("Oto schemat:"));
        assert!(html.contains("Koniec akapitu."));
    }

    #[test]
    fn test_collapsible_trace_callout() {
        let input = "@trace{title=\"Wielo-spektralny ślad myślenia (AST Trace)\", badge=\"4 fazy\", collapsible=true}\n[1. Katalizator Ingestion] Zindeksowano zależności.\n@end";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("<details class=\"nvt-callout nvt-callout-trace nvt-collapsible-box\" open"));
        assert!(html.contains("<summary class=\"nvt-callout-header nvt-collapsible-summary\""));
        assert!(html.contains("Wielo-spektralny ślad myślenia (AST Trace)"));
        assert!(html.contains("<span class=\"nvt-callout-badge\">4 fazy</span>"));
        assert!(html.contains("<span class=\"nvt-collapsible-chevron\">"));
        assert!(html.contains("Zindeksowano zależności."));
    }

    #[test]
    fn test_colored_text_and_same_line_vline() {
        let input = "||| c{cyan}[Katalizator] Tekst w tej samej linii co kreska pionowa.";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("class=\"nvt-vline\""));
        assert!(html.contains("class=\"nvt-colored-text\""));
        assert!(html.contains("Katalizator"));
        assert!(html.contains("Tekst w tej samej linii co kreska pionowa."));
    }

    #[test]
    fn test_module_header_and_directive_callouts() {
        let input = r#"module: "Noven.Core.Memory" | spec: 2.4.0

:::callout[danger]{title="Krytyczny Rygor Pamięci WAL"}
Wszystkie bufory transakcyjne muszą zwalniać wskaźniki bez alokacji sterty.
:::

:::callout[tip]{title="Optymalizacja SIMD JSON"}
Wykorzystaj wektoryzację AVX2 / NEON do bezkopiącego parsowania AST.
:::"#;
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        // Sprawdź nagłówek modułu
        assert!(html.contains("class=\"nvt-module-header\""));
        assert!(html.contains("Noven.Core.Memory"));
        assert!(html.contains("2.4.0"));
        assert!(html.contains("nvt-module-chip-primary"));
        assert!(html.contains("nvt-module-chip-spec"));

        // Sprawdź callout danger / error
        assert!(html.contains("nvt-callout-error") || html.contains("nvt-callout-danger"));
        assert!(html.contains("Krytyczny Rygor Pamięci WAL"));
        assert!(html.contains("Wszystkie bufory transakcyjne muszą zwalniać wskaźniki"));

        // Sprawdź callout tip
        assert!(html.contains("nvt-callout-tip"));
        assert!(html.contains("Optymalizacja SIMD JSON"));
        assert!(html.contains("Wykorzystaj wektoryzację AVX2 / NEON"));
    }

    #[test]
    fn test_tip_callout_does_not_trigger_point_link() {
        let input = "Oto box tip{\nUżyj skrótu Ctrl+S do zapisu.\n}\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-callout-tip"));
        assert!(html.contains("Użyj skrótu Ctrl+S do zapisu."));
        // Upewnij się, że nie wygenerowano fałszywego odnośnika p{}
        assert!(!html.contains("class=\"nvt-point-link\""));

        // Test jednolinijkowy
        let single_line = "tip{Szybka podpowiedź}";
        let mut lexer2 = Lexer::new(single_line);
        let tokens2 = lexer2.tokenize();
        let ast2 = Parser::parse(tokens2);
        let html2 = Renderer::render(&ast2);
        assert!(html2.contains("nvt-callout-tip"));
        assert!(html2.contains("Szybka podpowiedź"));
        assert!(!html2.contains("class=\"nvt-point-link\""));
    }

    #[test]
    fn test_point_link_syntax_and_anchors() {
        let input = "Odwiedź p{architektura.nvt#backend | Backend Arch} oraz p{todo.md} i [[Notatka#Sekcja]].";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("class=\"nvt-point-link\""));
        assert!(html.contains("data-target=\"architektura.nvt#backend\""));
        assert!(html.contains("Backend Arch"));
        assert!(html.contains("data-target=\"todo.md\""));
        assert!(html.contains("todo.md"));
        assert!(html.contains("data-target=\"Notatka#Sekcja\""));
    }

    #[test]
    fn test_text_alignment_blocks_and_inlines() {
        let input = "align{center}\nTo jest wyśrodkowany blok akapitu.\nalign{}\n\nalign{right}\nTekst po prawej stronie.\nalign{e}\n\ncenter{Szybkie środkowanie inline}\n\njustify{Długi tekst z wyrównaniem do obu marginesów na stronie.}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("nvt-align-center"));
        assert!(html.contains("text-align: center;"));
        assert!(html.contains("To jest wyśrodkowany blok akapitu."));

        assert!(html.contains("nvt-align-right"));
        assert!(html.contains("text-align: right;"));
        assert!(html.contains("Tekst po prawej stronie."));

        assert!(html.contains("Szybkie środkowanie inline"));
        assert!(html.contains("nvt-align-justify"));
        assert!(html.contains("text-align: justify;"));
    }

    #[test]
    fn test_mermaid_block_and_markdown_code_fences() {
        let input = "```mermaid\ngraph TD\n    A[Start] --> B[Koniec]\n```\n\nmermaid{\nsequenceDiagram\n    Alice->>Bob: Hello\n}\n\ncode{s, mermaid}\ngraph LR\n    C --> D\ncode{e}";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(html.contains("class=\"mermaid nvt-mermaid-code\""));
        assert!(html.contains("graph TD"));
        assert!(html.contains("sequenceDiagram"));
        assert!(html.contains("graph LR"));
        assert!(html.contains("Diagram Mermaid"));
    }

    #[test]
    fn test_explicit_escaped_newline_break() {
        let input = "Linia 1\\nLinia 2\ntable{}
[Komórka A\\nKomórka B | Wartość]\nŚcieżka: C:\\noven\\notes\nDosłowne: \\\\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);
        assert!(html.contains("<br />"), "HTML powinien zawierać <br /> dla jawnego \\n: {html}");
        assert!(html.contains("Komórka A<br />Komórka B"), "Tabela powinna renderować <br /> dla \\n: {html}");
        assert!(html.contains("C:novennotes") || html.contains("C:\\noven") || !html.contains("C:<br />oven"), "Ścieżka C:\\noven nie powinna łamać linii: {html}");
    }

    #[test]
    fn test_inline_tokens_coalesce_into_single_paragraph() {
        let input = "Analiza skryptów (`main_menu_ui`, `pause_menu_ui`,\n`tutorial_director`) ujawniła *{5 realnych pułapek} w kodzie.\n\nDrugi akapit z _{kursywą} i p{notatka|linkiem}.";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        let p_count = html.matches("<p>").count();
        assert_eq!(p_count, 2, "Oczekiwano dokładnie 2 akapitów <p>, otrzymano {p_count}: {html}");
        assert!(
            html.contains("(<code>main_menu_ui</code>, <code>pause_menu_ui</code>, <code>tutorial_director</code>) ujawniła <strong>5 realnych pułapek</strong> w kodzie."),
            "Nieoczekiwany HTML: {html}"
        );
        assert!(html.contains("<em>kursywą</em>"));
        assert!(html.contains("nvt-point-link"));
    }

    #[test]
    fn test_font_base_directive_and_mixed_list_checkbox() {
        let input = "font_base{15}\n\n- +[x] UX-01 Zadanie @task{id=t1, column=\"Done\", priority=3}\n- +[] QA-01 Otwarte @task{id=t2, column=\"Backlog\", priority=2}\n- [x] Markdown check\n- [Katalizator]{cyan} Zwykły punkt z kolorem\n";
        let mut lexer = Lexer::new(input);
        let tokens = lexer.tokenize();
        let ast = Parser::parse(tokens);
        let html = Renderer::render(&ast);

        assert!(!html.contains("font_base{15}"), "Dyrektywa font_base nie powinna renderować się dosłownie: {html}");
        assert!(html.contains("data-font-base=\"15\""), "Brak atrybutu data-font-base: {html}");
        assert!(html.contains("UX-01 Zadanie"), "Checkbox - +[x] nie powinien znikać: {html}");
        assert!(html.contains("QA-01 Otwarte"));
        assert!(html.contains("Markdown check"));
        assert!(html.contains("Zwykły punkt z kolorem"));
        assert!(html.contains("nvt-colored-text"));
    }
}