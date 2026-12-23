use super::tokens::{TaskAnnotation, Token};

pub struct Lexer<'a> {
    input: &'a str,
    pos: usize,
    inline_only: bool,
}

impl<'a> Lexer<'a> {
    pub fn new(input: &'a str) -> Self {
        Self {
            input,
            pos: 0,
            inline_only: false,
        }
    }

    pub fn new_inline(input: &'a str) -> Self {
        Self {
            input,
            pos: 0,
            inline_only: true,
        }
    }

    pub fn tokenize(&mut self) -> Vec<Token> {
        let mut tokens = Vec::new();

        while self.pos < self.input.len() {
            let current_slice = &self.input[self.pos..];

            // 1. Newline
            if current_slice.starts_with('\n') {
                tokens.push(Token::Newline);
                self.pos += 1;
                continue;
            }
            if current_slice.starts_with("\r\n") {
                tokens.push(Token::Newline);
                self.pos += 2;
                continue;
            }

            let is_start_of_line = self.pos == 0 || self.input.as_bytes()[self.pos - 1] == b'\n';

            // 2. Block elements (tylko na początku linii z opcjonalnym wcięciem)
            if is_start_of_line && !self.inline_only {
                // Count leading whitespace on this line for indentation and subpoints
                let mut ws_len = 0;
                let mut tab_count = 0;
                let mut space_count = 0;
                for b in current_slice.bytes() {
                    if b == b'\t' {
                        tab_count += 1;
                        ws_len += 1;
                    } else if b == b' ' {
                        space_count += 1;
                        ws_len += 1;
                    } else {
                        break;
                    }
                }
                let indent = tab_count + (space_count / 2);
                let after_ws = &current_slice[ws_len..];

                // If line contains only whitespace followed by newline, skip whitespace
                if after_ws.starts_with('\n') || after_ws.starts_with("\r\n") {
                    self.pos += ws_len;
                    continue;
                }

                // Raw Block: raw{s} ... raw{e}
                if after_ws.starts_with("raw{s}") {
                    self.pos += ws_len + 6;
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }
                    let mut raw_content = String::new();
                    while self.pos < self.input.len() {
                        let rest = &self.input[self.pos..];
                        if rest.starts_with("raw{e}") {
                            self.pos += 6;
                            break;
                        }
                        let c = rest.chars().next().unwrap();
                        raw_content.push(c);
                        self.pos += c.len_utf8();
                    }
                    tokens.push(Token::RawBlock(raw_content));
                    continue;
                }

                // Code Block: code{s, rust} ... code{e} lub code{rust} ... code{}
                if after_ws.starts_with("code{") {
                    self.pos += ws_len;
                    let end_brace = self.find_next('}');
                    let mut params = self.input[self.pos + 5..end_brace].to_string();
                    if params.starts_with("s,") {
                        params = params[2..].trim().to_string();
                    } else if params.starts_with('s') {
                        params = params[1..].trim().to_string();
                    }
                    self.pos = end_brace + 1;
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }

                    let mut code_content = String::new();
                    while self.pos < self.input.len() {
                        let slice = &self.input[self.pos..];
                        if slice.starts_with("code{e}") || slice.starts_with("code{}") {
                            self.pos += if slice.starts_with("code{e}") { 7 } else { 6 };
                            break;
                        }
                        let c = slice.chars().next().unwrap();
                        code_content.push(c);
                        self.pos += c.len_utf8();
                    }
                    if params.trim().eq_ignore_ascii_case("mermaid") {
                        tokens.push(Token::MermaidBlock(code_content));
                    } else {
                        tokens.push(Token::CodeBlock(params, code_content));
                    }
                    continue;
                }

                // Markdown Code Block: ```mermaid or ```lang
                if after_ws.starts_with("```") {
                    self.pos += ws_len + 3;
                    let line_end = self.find_next('\n');
                    let lang = self.input[self.pos..line_end].trim().to_string();
                    self.pos = line_end;
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                        self.pos += 1;
                    }
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }

                    let mut code_content = String::new();
                    while self.pos < self.input.len() {
                        let slice = &self.input[self.pos..];
                        let at_line_start = self.pos == 0 || self.input.as_bytes()[self.pos - 1] == b'\n';
                        let trimmed = slice.trim_start_matches([' ', '\t']);
                        if at_line_start && trimmed.starts_with("```") {
                            let next_nl = self.find_next('\n');
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                self.pos += 1;
                            }
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                self.pos += 1;
                            }
                            break;
                        }
                        let c = slice.chars().next().unwrap();
                        code_content.push(c);
                        self.pos += c.len_utf8();
                    }
                    if lang.trim().eq_ignore_ascii_case("mermaid") {
                        tokens.push(Token::MermaidBlock(code_content));
                    } else {
                        tokens.push(Token::CodeBlock(lang, code_content));
                    }
                    continue;
                }

                // Dedicated Mermaid Block: mermaid{ ... } or mermaid{s} ... mermaid{e}
                if after_ws.starts_with("mermaid{") {
                    self.pos += ws_len + 8;
                    let line_end = self.find_next('\n');
                    let first_line = &self.input[self.pos..line_end];
                    if let Some(brace_idx) = first_line.find('}') {
                        self.pos += brace_idx + 1;
                    }
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                        self.pos += 1;
                    }
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }

                    let mut mermaid_content = String::new();
                    while self.pos < self.input.len() {
                        let slice = &self.input[self.pos..];
                        let at_line_start = self.pos == 0 || self.input.as_bytes()[self.pos - 1] == b'\n';
                        let trimmed = slice.trim_start_matches([' ', '\t']);
                        if at_line_start && (trimmed.starts_with("mermaid{e}") || trimmed.starts_with("mermaid{}")) {
                            let next_nl = self.find_next('\n');
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                self.pos += 1;
                            }
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                self.pos += 1;
                            }
                            break;
                        }
                        if at_line_start && trimmed.starts_with('}') && (trimmed.len() == 1 || trimmed[1..].starts_with('\r') || trimmed[1..].starts_with('\n')) {
                            let next_nl = self.find_next('\n');
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                self.pos += 1;
                            }
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                self.pos += 1;
                            }
                            break;
                        }
                        let c = slice.chars().next().unwrap();
                        mermaid_content.push(c);
                        self.pos += c.len_utf8();
                    }
                    tokens.push(Token::MermaidBlock(mermaid_content));
                    continue;
                }

                // Text Alignment Block:
                // align{center} ... align{} / align{e}
                // align{right} ... align{}
                // align{justify} ... align{} / align{fill}
                // align{left} ... align{}
                // center{s} ... center{e} lub center{ ... }
                // right{s} ... right{e} lub right{ ... }
                // justify{s} ... justify{e} lub justify{ ... }
                // left{s} ... left{e} lub left{ ... }
                let align_prefix_candidate = ["align{", "center{s}", "right{s}", "justify{s}", "left{s}", "center{", "right{", "justify{", "left{"]
                    .into_iter()
                    .find(|p| after_ws.starts_with(p));

                if let Some(prefix) = align_prefix_candidate {
                    let is_generic = prefix == "align{";
                    let mut align_type = match prefix {
                        "center{s}" | "center{" => "center".to_string(),
                        "right{s}" | "right{" => "right".to_string(),
                        "justify{s}" | "justify{" => "justify".to_string(),
                        "left{s}" | "left{" => "left".to_string(),
                        _ => String::new(),
                    };

                    self.pos += ws_len;
                    let line_end = self.find_next('\n');
                    let first_line = &self.input[self.pos..line_end];

                    let mut is_block = false;

                    if is_generic {
                        if let Some(end_brace) = first_line.find('}') {
                            let inner_param = first_line[6..end_brace].trim();
                            if inner_param.contains(',') || inner_param.contains(':') {
                                let (a, text) = if let Some((a, text)) = inner_param.split_once(',') {
                                    (a.trim(), text.trim())
                                } else {
                                    inner_param.split_once(':').unwrap()
                                };
                                align_type = a.trim().to_string();
                                let content = text.trim().to_string();
                                self.pos += end_brace + 1;
                                tokens.push(Token::TextAlign { align: align_type, content });
                                continue;
                            } else {
                                align_type = inner_param.to_string();
                                if ["center", "right", "justify", "fill", "left"].contains(&align_type.to_lowercase().as_str()) {
                                    is_block = true;
                                    self.pos += end_brace + 1;
                                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                        self.pos += 1;
                                    }
                                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                        self.pos += 1;
                                    }
                                }
                            }
                        }
                    } else if prefix.ends_with("{s}") {
                        is_block = true;
                        self.pos += prefix.len();
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }
                    } else if first_line.trim_end().ends_with('}') && !first_line.contains('\n') {
                        let inner = &first_line[prefix.len()..first_line.trim_end().len() - 1];
                        let content = inner.trim().to_string();
                        self.pos = line_end;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }
                        tokens.push(Token::TextAlign { align: align_type, content });
                        continue;
                    } else {
                        is_block = true;
                        self.pos += prefix.len();
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }
                    }

                    if is_block {
                        let close_tag1 = "align{}".to_string();
                        let close_tag2 = "align{e}".to_string();
                        let close_tag3 = "align{end}".to_string();
                        let close_tag4 = format!("{align_type}{{}}");
                        let close_tag5 = format!("{align_type}{{e}}");

                        let mut block_content = String::new();
                        while self.pos < self.input.len() {
                            let slice = &self.input[self.pos..];
                            let at_line_start = self.pos == 0 || self.input.as_bytes()[self.pos - 1] == b'\n';
                            let trimmed = slice.trim_start_matches([' ', '\t']);
                            if at_line_start
                                && (trimmed.starts_with(&close_tag1)
                                    || trimmed.starts_with(&close_tag2)
                                    || trimmed.starts_with(&close_tag3)
                                    || trimmed.starts_with(&close_tag4)
                                    || trimmed.starts_with(&close_tag5)
                                    || (trimmed.starts_with('}')
                                        && (trimmed.len() == 1
                                            || trimmed[1..].starts_with('\r')
                                            || trimmed[1..].starts_with('\n'))))
                            {
                                let next_nl = self.find_next('\n');
                                self.pos = next_nl;
                                if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                    self.pos += 1;
                                }
                                if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                    self.pos += 1;
                                }
                                break;
                            }
                            let c = slice.chars().next().unwrap();
                            block_content.push(c);
                            self.pos += c.len_utf8();
                        }
                        tokens.push(Token::TextAlign { align: align_type, content: block_content });
                        continue;
                    }
                }

                // Module Spec Header: module: "..." | spec: 2.4.0 | status: ...
                if after_ws.starts_with("module:") || after_ws.starts_with("module{") {
                    self.pos += ws_len;
                    let line_end = self.find_next('\n');
                    let raw_line = self.input[self.pos..line_end].trim();
                    self.pos = line_end;
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                        self.pos += 1;
                    }
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }

                    tokens.push(Token::ModuleHeader(raw_line.to_string()));
                    continue;
                }

                // Markdown directive callouts: :::callout[danger]{title="..."} ... :::
                if after_ws.starts_with(":::") {
                    self.pos += ws_len + 3;
                    let line_end = self.find_next('\n');
                    let first_line = self.input[self.pos..line_end].trim();
                    self.pos = line_end;
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                        self.pos += 1;
                    }
                    if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                        self.pos += 1;
                    }

                    let mut kind = "note".to_string();
                    let mut options = String::new();

                    let mut rest = first_line;
                    if rest.starts_with("callout") {
                        rest = rest["callout".len()..].trim();
                    }
                    if rest.starts_with('[') {
                        if let Some(bracket_end) = rest.find(']') {
                            kind = rest[1..bracket_end].trim().to_lowercase();
                            rest = rest[bracket_end + 1..].trim();
                        }
                    } else if let Some(brace_start) = rest.find('{') {
                        let potential_kind = rest[..brace_start].trim().to_lowercase();
                        if !potential_kind.is_empty() {
                            kind = potential_kind;
                        }
                        rest = &rest[brace_start..];
                    } else if !rest.is_empty() && !rest.starts_with('{') {
                        kind = rest.trim().to_lowercase();
                        rest = "";
                    }

                    if rest.starts_with('{') {
                        if let Some(brace_end) = rest.rfind('}') {
                            options = rest[1..brace_end].trim().to_string();
                        }
                    }

                    if kind == "danger" {
                        kind = "error".to_string();
                    } else if kind == "warning" {
                        kind = "warn".to_string();
                    } else if kind == "info" {
                        kind = "note".to_string();
                    }

                    let mut content = String::new();
                    while self.pos < self.input.len() {
                        let next_nl = self.find_next('\n');
                        let line_full = &self.input[self.pos..next_nl];
                        let line_trimmed = line_full.trim();

                        if line_trimmed.starts_with(":::") {
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                                self.pos += 1;
                            }
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                self.pos += 1;
                            }
                            break;
                        }

                        content.push_str(line_full);
                        self.pos = next_nl;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            content.push('\n');
                            self.pos += 1;
                        }
                    }

                    tokens.push(Token::Callout { kind, options, content });
                    continue;
                }

                // Callout boxes: note{...}, warn{...}, error{...}, tip{...}, box{...}, trace{...}, details{...}, collapse{...}, decision{...}, proposal{...}
                let callout_prefix = [
                    "@trace{", "@note{", "@warn{", "@error{", "@tip{", "@box{", "@callout{", "@details{", "@collapse{",
                    "@decision{", "@proposal{",
                    "note{", "warn{", "error{", "tip{", "box{", "callout{", "trace{", "details{", "collapse{",
                    "decision{", "proposal{"
                ]
                    .into_iter()
                    .find(|prefix| after_ws.starts_with(prefix));

                if let Some(prefix) = callout_prefix {
                    self.pos += ws_len;
                    let kind = prefix.trim_start_matches('@').trim_end_matches('{').to_string();
                    let line_end = self.find_next('\n');
                    let first_line = &self.input[self.pos..line_end];

                    let rest_of_first_line = &first_line[prefix.len()..];
                    let trimmed_rest = rest_of_first_line.trim();

                    // Case A: pusty callout lub natychmiastowe zamknięcie np. "tip{}"
                    if trimmed_rest == "}" {
                        self.pos = line_end;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }
                        tokens.push(Token::Callout {
                            kind,
                            options: String::new(),
                            content: String::new(),
                        });
                        continue;
                    }

                    // Case B: jednolinijkowy callout z treścią bez opcji np. "tip{To jest wskazówka}"
                    if trimmed_rest.ends_with('}') && !trimmed_rest[..trimmed_rest.len() - 1].contains('=') {
                        let inner = trimmed_rest[..trimmed_rest.len() - 1].trim().to_string();
                        self.pos = line_end;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
                            self.pos += 1;
                        }
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }
                        tokens.push(Token::Callout {
                            kind,
                            options: String::new(),
                            content: inner,
                        });
                        continue;
                    }

                    let (options, content_start) = if let Some(end_brace) = rest_of_first_line.find('}') {
                        let opts = rest_of_first_line[..end_brace].to_string();
                        let mut after = self.pos + prefix.len() + end_brace + 1;
                        if after < self.input.len() && self.input.as_bytes()[after] == b'\r' {
                            after += 1;
                        }
                        if after < self.input.len() && self.input.as_bytes()[after] == b'\n' {
                            after += 1;
                        }
                        (opts, after)
                    } else {
                        let mut after = line_end;
                        if after < self.input.len() && self.input.as_bytes()[after] == b'\r' {
                            after += 1;
                        }
                        if after < self.input.len() && self.input.as_bytes()[after] == b'\n' {
                            after += 1;
                        }
                        (String::new(), after)
                    };

                    self.pos = content_start;

                    // Content until note{} / warn{} / box{} lub pojedynczy zamykający } w nowej linii
                    let closing_tag1 = format!("{prefix}}}");
                    let closing_tag2 = format!("{kind}{{}}");
                    let mut content = String::new();
                    let mut callout_depth = 1;
                    let mut in_code_block = false;
                    let mut in_raw_block = false;

                    while self.pos < self.input.len() {
                        let next_nl = self.find_next('\n');
                        let line_full = &self.input[self.pos..next_nl];
                        let line_trimmed = line_full.trim();

                        if in_code_block {
                            if line_trimmed.starts_with("code{e}") || line_trimmed.starts_with("code{}") {
                                in_code_block = false;
                            }
                            content.push_str(line_full);
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                content.push('\n');
                                self.pos += 1;
                            }
                            continue;
                        }

                        if in_raw_block {
                            if line_trimmed.starts_with("raw{e}") {
                                in_raw_block = false;
                            }
                            content.push_str(line_full);
                            self.pos = next_nl;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                content.push('\n');
                                self.pos += 1;
                            }
                            continue;
                        }

                        if line_trimmed.starts_with("code{") {
                            in_code_block = true;
                        } else if line_trimmed.starts_with("raw{s}") {
                            in_raw_block = true;
                        }

                        let is_nested_callout_open = [
                            "@note{", "@warn{", "@error{", "@tip{", "@box{", "@callout{", "@trace{", "@details{", "@collapse{",
                            "@decision{", "@proposal{",
                            "note{", "warn{", "error{", "tip{", "box{", "callout{", "trace{", "details{", "collapse{",
                            "decision{", "proposal{"
                        ]
                            .iter()
                            .any(|p| line_trimmed.starts_with(p));

                        let is_closing = line_trimmed == "}"
                            || line_trimmed == "@end"
                            || line_trimmed == closing_tag1
                            || line_trimmed == closing_tag2
                            || line_trimmed == "note{}"
                            || line_trimmed == "warn{}"
                            || line_trimmed == "error{}"
                            || line_trimmed == "tip{}"
                            || line_trimmed == "box{}"
                            || line_trimmed == "callout{}"
                            || line_trimmed == "trace{}"
                            || line_trimmed == "details{}"
                            || line_trimmed == "collapse{}"
                            || line_trimmed == "decision{}"
                            || line_trimmed == "proposal{}"
                            || line_trimmed == "@note{}"
                            || line_trimmed == "@warn{}"
                            || line_trimmed == "@error{}"
                            || line_trimmed == "@tip{}"
                            || line_trimmed == "@box{}"
                            || line_trimmed == "@callout{}"
                            || line_trimmed == "@trace{}"
                            || line_trimmed == "@details{}"
                            || line_trimmed == "@collapse{}"
                            || line_trimmed == "@decision{}"
                            || line_trimmed == "@proposal{}";

                        if is_closing {
                            if callout_depth > 1 {
                                callout_depth -= 1;
                                content.push_str(line_full);
                                self.pos = next_nl;
                                if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                    content.push('\n');
                                    self.pos += 1;
                                }
                                continue;
                            } else {
                                self.pos = next_nl;
                                if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                    self.pos += 1;
                                }
                                break;
                            }
                        }

                        if is_nested_callout_open {
                            callout_depth += 1;
                        }

                        content.push_str(line_full);
                        self.pos = next_nl;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            content.push('\n');
                            self.pos += 1;
                        }
                    }

                    tokens.push(Token::Callout {
                        kind,
                        options,
                        content: content.trim_end_matches(&['\r', '\n'][..]).to_string(),
                    });
                    continue;
                }

                // Table: table lub table{opcje} z wierszami [cell | cell]
                if after_ws.starts_with("table") {
                    self.pos += ws_len;
                    let end_of_first_line = self.find_next('\n');
                    let first_line = self.input[self.pos..end_of_first_line].trim();
                    let is_table_header = first_line == "table" 
                        || (first_line.starts_with("table{") && first_line.ends_with('}'));

                    if is_table_header {
                        let options = if first_line.starts_with("table{") {
                            first_line[6..first_line.len() - 1].to_string()
                        } else {
                            String::new()
                        };

                        self.pos = end_of_first_line;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                            self.pos += 1;
                        }

                        let mut rows = Vec::new();
                        while self.pos < self.input.len() {
                            let line_slice = &self.input[self.pos..];
                            let trimmed = line_slice.trim_start();
                            if !trimmed.starts_with('[') {
                                break;
                            }
                            let end_line = self.find_next('\n');
                            let row_line = self.input[self.pos..end_line].trim();
                            self.pos = end_line;
                            if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\n' {
                                self.pos += 1;
                            }

                            if row_line.starts_with('[') && row_line.ends_with(']') {
                                let row_content = &row_line[1..row_line.len() - 1];
                                let cells = parse_table_row(row_content);
                                rows.push(cells);
                            } else {
                                break;
                            }
                        }

                        tokens.push(Token::Table { options, rows });
                        continue;
                    }
                }

                // Live Widgets: image{...}, img{...}, bar_graph{...}, circle_graph{...}, progress_bar{...}, burndown{...}, velocity{...}, kanban{...}, task_list{...}, calendar{...}
                let widget_prefix = ["image{", "img{", "bar_graph{", "circle_graph{", "progress_bar{", "burndown{", "velocity{", "kanban{", "task_list{", "calendar{"]
                    .into_iter()
                    .find(|prefix| after_ws.starts_with(prefix));

                if let Some(prefix) = widget_prefix {
                    self.pos += ws_len;
                    let widget_type = prefix.trim_end_matches('{').to_string();
                    let end_brace = self.find_next('}');
                    let params = self.input[self.pos + prefix.len()..end_brace].to_string();
                    self.pos = end_brace + 1;
                    tokens.push(Token::LiveWidget { widget_type, params });
                    continue;
                }

                // Horizontal Rule z opcjonalnymi parametrami
                if after_ws.starts_with("---") {
                    self.pos += ws_len;
                    let end_of_line = self.find_next('\n');
                    let line = self.input[self.pos..end_of_line].trim();
                    self.pos = end_of_line;
                    let params = if line.starts_with("---{") && line.ends_with('}') {
                        line[4..line.len() - 1].to_string()
                    } else {
                        String::new()
                    };
                    tokens.push(Token::HorizontalRule(params));
                    continue;
                }

                // Vertical Rule: ||| lub |||{height=80, margin="0 20px", color="#6366f1"} lub vline{...}
                if after_ws.starts_with("|||") {
                    self.pos += ws_len + 3;
                    let params = if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'{' {
                        if let Some(end_brace) = self.input[self.pos..].find('}') {
                            let p = self.input[self.pos + 1..self.pos + end_brace].to_string();
                            self.pos += end_brace + 1;
                            p
                        } else {
                            String::new()
                        }
                    } else {
                        String::new()
                    };
                    tokens.push(Token::VerticalRule(params));
                    continue;
                }

                if after_ws.starts_with("vline{") {
                    self.pos += ws_len;
                    let end_brace = self.find_next('}');
                    let params = self.input[self.pos + 6..end_brace].to_string();
                    self.pos = end_brace + 1;
                    tokens.push(Token::VerticalRule(params));
                    continue;
                }

                // Nagłówki: # Tytuł lub # Tytuł @id{custom-id}
                if after_ws.starts_with('#') {
                    let mut level = 0;
                    let mut temp_pos = self.pos + ws_len;
                    while temp_pos < self.input.len() && self.input.as_bytes()[temp_pos] == b'#' {
                        level += 1;
                        temp_pos += 1;
                    }
                    if level <= 6 && temp_pos < self.input.len() && self.input.as_bytes()[temp_pos] == b' ' {
                        self.pos = temp_pos + 1;
                        let line = self.read_until('\n');
                        let (content, custom_id) = parse_heading_id(&line);
                        tokens.push(Token::Heading(level.min(4) as u8, content, custom_id));
                        continue;
                    }
                }

                // Dyrektywa bazowego rozmiaru czcionki: font_base{15} lub font_base{15px}
                if after_ws.starts_with("font_base{") {
                    self.pos += ws_len;
                    if let Some(inner) = self.extract_bracketed(10) {
                        let num_str = inner.trim().trim_end_matches("px").trim();
                        if let Ok(size) = num_str.parse::<u8>() {
                            tokens.push(Token::FontBase(size.clamp(10, 32)));
                        }
                        continue;
                    }
                }

                // Checkboxy: +[] Zadanie, - +[] Zadanie, * +[] Zadanie lub - [ ] / - [x]
                let checkbox_open_len = if after_ws.starts_with("+[") {
                    Some(2)
                } else if after_ws.starts_with("- +[") || after_ws.starts_with("* +[") {
                    Some(4)
                } else if (after_ws.starts_with("- [") || after_ws.starts_with("* ["))
                    && after_ws.get(3..).and_then(|s| s.find(']')).is_some_and(|end| {
                        let state_slice = &after_ws[3..3 + end];
                        let after_bracket = &after_ws[3 + end + 1..];
                        !after_bracket.starts_with('{')
                            && matches!(state_slice.trim(), "" | "x" | "X" | "/" | "~")
                    })
                {
                    Some(3)
                } else {
                    None
                };

                if let Some(open_len) = checkbox_open_len {
                    if let Some(end_bracket_rel) = after_ws[open_len..].find(']') {
                        let state = after_ws[open_len..open_len + end_bracket_rel].to_string();
                        self.pos += ws_len + open_len + end_bracket_rel + 1;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b' ' {
                            self.pos += 1;
                        }
                        let line = self.read_until('\n');
                        let (clean_content, task_ann) = parse_task_annotation(&line);
                        tokens.push(Token::Checkbox {
                            indent,
                            state,
                            content: clean_content,
                            task_annotation: task_ann,
                        });
                        continue;
                    }
                }

                // Listy punktowane: - Punkt lub * Punkt
                if after_ws.starts_with("- ") || after_ws.starts_with("* ") {
                    self.pos += ws_len + 2;
                    let content = self.read_until('\n');
                    tokens.push(Token::ListItem { indent, content });
                    continue;
                }

                // Listy numerowane: 1. Punkt
                if let Some((num, advance)) = parse_enum_prefix(after_ws) {
                    self.pos += ws_len + advance;
                    let content = self.read_until('\n');
                    tokens.push(Token::EnumItem { indent, num, content });
                    continue;
                }
            }

            // 3. Inline elementy z obsługą ucieczki (Escaping) oraz jawnego \n
            if current_slice.starts_with('\\') {
                if current_slice.len() == 1 {
                    self.pos += 1;
                    tokens.push(Token::Text("\\".to_string()));
                    continue;
                }
                let prev_char = if self.pos > 0 {
                    self.input[..self.pos].chars().next_back()
                } else {
                    None
                };
                // Traktuj \n jako przełamanie linii, o ile nie stanowi ścieżki Windows (C:\notes)
                if current_slice.starts_with("\\n") && prev_char != Some(':') {
                    self.pos += 2;
                    tokens.push(Token::LineBreak);
                    continue;
                }
                // Escape next char
                self.pos += 1;
                let c = self.input[self.pos..].chars().next().unwrap();
                self.pos += c.len_utf8();
                tokens.push(Token::Text(c.to_string()));
                continue;
            }

            // Inline formatting
            if current_slice.starts_with("*{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    self.consume_optional_symmetry("*");
                    tokens.push(Token::Bold(inner));
                    continue;
                }
            }
            if current_slice.starts_with("_{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    self.consume_optional_symmetry("_");
                    tokens.push(Token::Italic(inner));
                    continue;
                }
            }
            if current_slice.starts_with("~{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    self.consume_optional_symmetry("~");
                    tokens.push(Token::Strikethrough(inner));
                    continue;
                }
            }
            if current_slice.starts_with("__{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    self.consume_optional_symmetry("__");
                    tokens.push(Token::Underline(inner));
                    continue;
                }
            }
            if current_slice.starts_with("+++{") {
                if let Some(inner) = self.extract_bracketed(4) {
                    self.consume_optional_symmetry("+++");
                    tokens.push(Token::SizePlus(3, inner));
                    continue;
                }
            }
            if current_slice.starts_with("++{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    self.consume_optional_symmetry("++");
                    tokens.push(Token::SizePlus(2, inner));
                    continue;
                }
            }
            if current_slice.starts_with("+{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    self.consume_optional_symmetry("+");
                    tokens.push(Token::SizePlus(1, inner));
                    continue;
                }
            }
            if current_slice.starts_with("---{") && !is_start_of_line {
                if let Some(inner) = self.extract_bracketed(4) {
                    self.consume_optional_symmetry("---");
                    tokens.push(Token::SizeMinus(3, inner));
                    continue;
                }
            }
            if current_slice.starts_with("--{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    self.consume_optional_symmetry("--");
                    tokens.push(Token::SizeMinus(2, inner));
                    continue;
                }
            }
            if current_slice.starts_with("-{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    self.consume_optional_symmetry("-");
                    tokens.push(Token::SizeMinus(1, inner));
                    continue;
                }
            }
            if current_slice.starts_with('`') {
                self.pos += 1;
                let end = self.find_next('`');
                let code = self.input[self.pos..end].to_string();
                self.pos = if end < self.input.len() { end + 1 } else { end };
                tokens.push(Token::InlineCode(code));
                continue;
            }
            if current_slice.starts_with("align{") {
                if let Some(inner) = self.extract_bracketed(6) {
                    if let Some((align_part, text_part)) = inner.split_once(',') {
                        tokens.push(Token::TextAlign {
                            align: align_part.trim().to_string(),
                            content: text_part.trim().to_string(),
                        });
                        continue;
                    } else if let Some((align_part, text_part)) = inner.split_once(':') {
                        tokens.push(Token::TextAlign {
                            align: align_part.trim().to_string(),
                            content: text_part.trim().to_string(),
                        });
                        continue;
                    }
                }
            }
            if current_slice.starts_with("center{") {
                if let Some(inner) = self.extract_bracketed(7) {
                    tokens.push(Token::TextAlign { align: "center".to_string(), content: inner });
                    continue;
                }
            }
            if current_slice.starts_with("right{") {
                if let Some(inner) = self.extract_bracketed(6) {
                    tokens.push(Token::TextAlign { align: "right".to_string(), content: inner });
                    continue;
                }
            }
            if current_slice.starts_with("justify{") {
                if let Some(inner) = self.extract_bracketed(8) {
                    tokens.push(Token::TextAlign { align: "justify".to_string(), content: inner });
                    continue;
                }
            }
            if current_slice.starts_with("left{") {
                if let Some(inner) = self.extract_bracketed(5) {
                    tokens.push(Token::TextAlign { align: "left".to_string(), content: inner });
                    continue;
                }
            }
            if current_slice.starts_with("image{") {
                if let Some(inner) = self.extract_bracketed(6) {
                    tokens.push(Token::LiveWidget {
                        widget_type: "image".to_string(),
                        params: inner,
                    });
                    continue;
                }
            }
            if current_slice.starts_with("img{") {
                if let Some(inner) = self.extract_bracketed(4) {
                    tokens.push(Token::LiveWidget {
                        widget_type: "image".to_string(),
                        params: inner,
                    });
                    continue;
                }
            }
            if let Some(stripped) = current_slice.strip_prefix("![[") {
                if let Some(end) = stripped.find("]]") {
                    let inner = stripped[..end].trim();
                    if !inner.is_empty() && !inner.contains('\n') {
                        let (src_part, alt_part) = if let Some((s, a)) = inner.split_once('|') {
                            (s.trim(), a.trim())
                        } else {
                            (inner, inner)
                        };
                        let params_str = format!("src=\"{src_part}\", alt=\"{alt_part}\"");
                        self.pos += 3 + end + 2;
                        tokens.push(Token::LiveWidget {
                            widget_type: "image".to_string(),
                            params: params_str,
                        });
                        continue;
                    }
                }
            }
            if current_slice.starts_with("![") {
                if let Some(close_bracket) = current_slice.find(']') {
                    let alt = &current_slice[2..close_bracket];
                    let after_bracket = &current_slice[close_bracket + 1..];
                    if after_bracket.starts_with('(') {
                        if let Some(close_paren) = after_bracket.find(')') {
                            let url = &after_bracket[1..close_paren];
                            let mut consumed_len = 2 + alt.len() + 1 + 1 + url.len() + 1;
                            let mut params_str = format!("src=\"{}\", alt=\"{}\"", url.trim(), alt.trim());
                            let after_paren = &current_slice[consumed_len..];
                            if after_paren.starts_with('{') {
                                if let Some(close_brace) = after_paren.find('}') {
                                    let extra_params = &after_paren[1..close_brace];
                                    params_str.push_str(", ");
                                    params_str.push_str(extra_params);
                                    consumed_len += 1 + extra_params.len() + 1;
                                }
                            }
                            self.pos += consumed_len;
                            tokens.push(Token::LiveWidget {
                                widget_type: "image".to_string(),
                                params: params_str,
                            });
                            continue;
                        }
                    }
                }
            }
            if current_slice.starts_with("vline{") {
                if let Some(inner) = self.extract_bracketed(6) {
                    tokens.push(Token::VerticalRule(inner));
                    continue;
                }
            }
            if current_slice.starts_with("|||") {
                self.pos += 3;
                let params = if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'{' {
                    if let Some(end_brace) = self.input[self.pos..].find('}') {
                        let p = self.input[self.pos + 1..self.pos + end_brace].to_string();
                        self.pos += end_brace + 1;
                        p
                    } else {
                        String::new()
                    }
                } else {
                    String::new()
                };
                tokens.push(Token::VerticalRule(params));
                continue;
            }
            if current_slice.starts_with("c{") || current_slice.starts_with("color{") {
                let is_word_boundary = if self.pos > 0 {
                    let prev_ch = self.input[..self.pos].chars().next_back().unwrap();
                    !prev_ch.is_alphanumeric() && prev_ch != '_'
                } else {
                    true
                };
                if is_word_boundary {
                    if let Some((color, content, consumed)) = try_parse_prefix_colored_text(current_slice) {
                        self.pos += consumed;
                        tokens.push(Token::ColoredText { color, content });
                        continue;
                    }
                }
            }
            if current_slice.starts_with('[') {
                if let Some((color, content, consumed)) = try_parse_bracket_colored_text(current_slice) {
                    self.pos += consumed;
                    tokens.push(Token::ColoredText { color, content });
                    continue;
                }
            }
            // Callouty inline: tip{...}, note{...}, warn{...}, error{...}, box{...}
            let inline_callout_match = [
                ("@trace{", "trace"), ("@note{", "note"), ("@warn{", "warn"), ("@error{", "error"),
                ("@tip{", "tip"), ("@box{", "box"), ("@callout{", "callout"),
                ("note{", "note"), ("warn{", "warn"), ("error{", "error"),
                ("tip{", "tip"), ("box{", "box"), ("callout{", "callout"), ("trace{", "trace"),
            ].into_iter().find(|(p, _)| current_slice.starts_with(p));

            if let Some((prefix, kind)) = inline_callout_match {
                let is_word_boundary = if self.pos > 0 {
                    let prev_ch = self.input[..self.pos].chars().next_back().unwrap();
                    !prev_ch.is_alphanumeric() && prev_ch != '_'
                } else {
                    true
                };
                if is_word_boundary {
                    if let Some(inner) = self.extract_bracketed(prefix.len()) {
                        tokens.push(Token::Callout {
                            kind: kind.to_string(),
                            options: String::new(),
                            content: inner,
                        });
                        continue;
                    }
                }
            }

            if current_slice.starts_with("@event{") {
                if let Some(inner) = self.extract_bracketed(7) {
                    tokens.push(Token::LiveEvent(inner));
                    continue;
                }
            }
            // Link punktowy p{...} - TYLKO na granicy słowa (nie wewnątrz np. tip{, step{)
            let is_p_link_start = current_slice.starts_with("p{") && {
                let prev = if self.pos > 0 {
                    self.input[..self.pos].chars().next_back()
                } else {
                    None
                };
                match prev {
                    Some(ch) => !ch.is_alphanumeric() && ch != '_',
                    None => true,
                }
            };
            if is_p_link_start {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::PointLink(inner));
                    continue;
                }
            }
            if let Some(stripped) = current_slice.strip_prefix("[[") {
                if let Some(end) = stripped.find("]]") {
                    let inner = stripped[..end].trim().to_string();
                    self.pos += 2 + end + 2;
                    tokens.push(Token::PointLink(inner));
                    continue;
                }
            }

            // Normalny tekst wczytywany partiami
            let mut text = String::new();
            while self.pos < self.input.len() {
                let rest = &self.input[self.pos..];
                let c = rest.chars().next().unwrap();
                if c == '\n' || c == '\r' || c == '\\' {
                    break;
                }

                if !text.is_empty() {
                    let prev_ch = text.chars().next_back();
                    let is_word_boundary = match prev_ch {
                        Some(ch) => !ch.is_alphanumeric() && ch != '_',
                        None => true,
                    };

                    let is_p_link = is_word_boundary && rest.starts_with("p{");
                    let is_callout = is_word_boundary && (
                        rest.starts_with("tip{") || rest.starts_with("note{") ||
                        rest.starts_with("warn{") || rest.starts_with("error{") ||
                        rest.starts_with("box{") || rest.starts_with("trace{") ||
                        rest.starts_with("@tip{") || rest.starts_with("@note{") ||
                        rest.starts_with("@warn{") || rest.starts_with("@error{") ||
                        rest.starts_with("@box{") || rest.starts_with("@trace{")
                    );
                    let is_color_prefix = is_word_boundary && (rest.starts_with("c{") || rest.starts_with("color{"));
                    let is_bracket_color = rest.starts_with('[') && try_parse_bracket_colored_text(rest).is_some();

                    if rest.starts_with("*{") || rest.starts_with("_{") || rest.starts_with("~{") || 
                       rest.starts_with("__{") || rest.starts_with("+{") || rest.starts_with("++{") || 
                       rest.starts_with("+++{") || rest.starts_with("-{") || rest.starts_with("--{") || 
                       (rest.starts_with("---{") && !is_start_of_line) || rest.starts_with('`') ||
                       is_p_link || is_callout || rest.starts_with("[[") || rest.starts_with("@event{") ||
                       rest.starts_with("image{") || rest.starts_with("img{") || rest.starts_with("![") ||
                       rest.starts_with("align{") || rest.starts_with("center{") || rest.starts_with("right{") ||
                       rest.starts_with("justify{") || rest.starts_with("left{") || rest.starts_with("mermaid{") ||
                       rest.starts_with("vline{") || rest.starts_with("|||") || is_color_prefix || is_bracket_color {
                        break;
                    }
                }

                text.push(c);
                self.pos += c.len_utf8();
            }
            if !text.is_empty() {
                tokens.push(Token::Text(text));
            }
        }

        tokens.push(Token::Eof);
        tokens
    }

    fn consume_optional_symmetry(&mut self, marker: &str) {
        let rest = &self.input[self.pos..];
        let next_open = format!("{marker}{{");
        if rest.starts_with(marker) && !rest.starts_with(&next_open) {
            self.pos += marker.len();
        }
    }

    fn read_until(&mut self, delimiter: char) -> String {
        let start = self.pos;
        while self.pos < self.input.len() {
            let slice = &self.input[self.pos..];
            let c = slice.chars().next().unwrap();
            if c == delimiter || (delimiter == '\n' && c == '\r') {
                break;
            }
            self.pos += c.len_utf8();
        }
        let result = self.input[start..self.pos].to_string();
        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b'\r' {
            self.pos += 1;
        }
        result
    }

    fn find_next(&self, delimiter: char) -> usize {
        let mut i = self.pos;
        while i < self.input.len() {
            let slice = &self.input[i..];
            let c = slice.chars().next().unwrap();
            if c == delimiter {
                return i;
            }
            i += c.len_utf8();
        }
        self.input.len()
    }

    fn extract_bracketed(&mut self, prefix_len: usize) -> Option<String> {
        let start = self.pos + prefix_len;
        let mut i = start;
        let mut depth = 1;
        while i < self.input.len() {
            let slice = &self.input[i..];
            let c = slice.chars().next().unwrap();
            if c == '{' {
                depth += 1;
            } else if c == '}' {
                depth -= 1;
                if depth == 0 {
                    let content = self.input[start..i].to_string();
                    self.pos = i + 1;
                    return Some(content);
                }
            }
            i += c.len_utf8();
        }
        None
    }
}

// Helpers
fn parse_table_row(content: &str) -> Vec<String> {
    let mut cells = Vec::new();
    let mut current = String::new();
    let mut chars = content.chars().peekable();

    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(&next) = chars.peek() {
                if next == '|' {
                    current.push('|');
                    chars.next();
                    continue;
                }
            }
            current.push('\\');
        } else if c == '|' {
            // Jeśli po | następuje > lub ^, to jest to część znacznika |> lub |^, a nie separator kolumny!
            if let Some(&next) = chars.peek() {
                if next == '>' || next == '^' {
                    current.push('|');
                    current.push(next);
                    chars.next();
                    continue;
                }
            }
            cells.push(current.trim().to_string());
            current.clear();
        } else {
            current.push(c);
        }
    }
    cells.push(current.trim().to_string());
    cells
}

fn parse_heading_id(content: &str) -> (String, Option<String>) {
    if let Some(pos) = content.find("@id{") {
        if let Some(end_brace) = content[pos..].find('}') {
            let id = content[pos + 4..pos + end_brace].trim().to_string();
            let clean_title = content[..pos].trim().to_string();
            return (clean_title, Some(id));
        }
    }
    (content.trim().to_string(), None)
}

fn parse_task_annotation(line: &str) -> (String, Option<TaskAnnotation>) {
    if let Some(pos) = line.find("@task{") {
        if let Some(end_brace) = line[pos..].find('}') {
            let params = &line[pos + 6..pos + end_brace];
            let clean_content = line[..pos].trim().to_string();

            let mut id = None;
            let mut column = None;
            let mut priority = None;
            let mut group = None;

            for part in params.split(',') {
                let part = part.trim();
                if let Some((k, v)) = part.split_once('=') {
                    let key = k.trim().to_lowercase();
                    let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                    match key.as_str() {
                        "id" => id = Some(val),
                        "column" | "col" => column = Some(val),
                        "priority" | "prio" => priority = Some(val),
                        "group" => group = Some(val),
                        _ => {}
                    }
                } else if !part.is_empty() && id.is_none() {
                    let val = part.trim_matches('"').trim_matches('\'').to_string();
                    id = Some(val);
                }
            }

            return (
                clean_content,
                Some(TaskAnnotation {
                    id,
                    column,
                    priority,
                    group,
                }),
            );
        }
    }
    (line.trim().to_string(), None)
}

fn parse_enum_prefix(slice: &str) -> Option<(u32, usize)> {
    let mut digits = String::new();
    let mut chars = slice.chars();
    let mut advance = 0;

    for c in chars.by_ref() {
        if c.is_ascii_digit() {
            digits.push(c);
            advance += 1;
        } else {
            break;
        }
    }

    if !digits.is_empty() && slice[advance..].starts_with(". ") {
        if let Ok(num) = digits.parse::<u32>() {
            return Some((num, advance + 2));
        }
    }
    None
}

fn match_balanced_delim(slice: &str, open: char, close: char) -> Option<(String, usize)> {
    if !slice.starts_with(open) {
        return None;
    }
    let open_len = open.len_utf8();
    let close_len = close.len_utf8();
    let mut depth = 0usize;
    let mut first_close_on_line = None;

    for (idx, ch) in slice.char_indices() {
        if ch == '\n' || ch == '\r' {
            break;
        }
        if ch == open {
            depth += 1;
        } else if ch == close {
            if first_close_on_line.is_none() {
                first_close_on_line = Some(idx);
            }
            depth = depth.saturating_sub(1);
            if depth == 0 {
                return Some((slice[open_len..idx].to_string(), idx + close_len));
            }
        }
    }

    if let Some(idx) = first_close_on_line {
        return Some((slice[open_len..idx].to_string(), idx + close_len));
    }

    None
}

fn is_named_nvt_color(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "cyan"
            | "sky"
            | "amber"
            | "orange"
            | "yellow"
            | "emerald"
            | "green"
            | "blue"
            | "indigo"
            | "purple"
            | "violet"
            | "rose"
            | "pink"
            | "red"
            | "teal"
            | "lime"
            | "fuchsia"
            | "slate"
            | "gray"
            | "grey"
            | "zinc"
            | "white"
    )
}

fn extract_color_attr(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let val = if let Some((k, v)) = trimmed.split_once('=') {
        let key = k.trim().to_lowercase();
        if matches!(key.as_str(), "color" | "c" | "fg" | "hex") {
            v.trim().trim_matches('"').trim_matches('\'').trim()
        } else {
            return None;
        }
    } else {
        trimmed.trim_matches('"').trim_matches('\'').trim()
    };
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

fn extract_bracket_color_attr(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some((k, v)) = trimmed.split_once('=') {
        let key = k.trim().to_lowercase();
        if matches!(key.as_str(), "color" | "c" | "fg" | "hex") {
            let val = v.trim().trim_matches('"').trim_matches('\'').trim();
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
        return None;
    }
    let unquoted = trimmed.trim_matches('"').trim_matches('\'').trim();
    if unquoted.starts_with('#')
        || unquoted.starts_with("rgb(")
        || unquoted.starts_with("rgba(")
        || unquoted.starts_with("hsl(")
        || unquoted.starts_with("hsla(")
        || is_named_nvt_color(unquoted)
    {
        return Some(unquoted.to_string());
    }
    None
}

fn try_parse_prefix_colored_text(slice: &str) -> Option<(String, String, usize)> {
    let prefix_name_len = if slice.starts_with("c{") {
        1
    } else if slice.starts_with("color{") {
        5
    } else {
        return None;
    };

    let (raw_color, brace_consumed) = match_balanced_delim(&slice[prefix_name_len..], '{', '}')?;
    let color = extract_color_attr(&raw_color)?;
    let after_brace = &slice[prefix_name_len + brace_consumed..];

    if after_brace.starts_with('[') {
        let (content, bracket_consumed) = match_balanced_delim(after_brace, '[', ']')?;
        Some((color, content, prefix_name_len + brace_consumed + bracket_consumed))
    } else if after_brace.starts_with('{') {
        let (content, bracket_consumed) = match_balanced_delim(after_brace, '{', '}')?;
        Some((color, content, prefix_name_len + brace_consumed + bracket_consumed))
    } else {
        None
    }
}

fn try_parse_bracket_colored_text(slice: &str) -> Option<(String, String, usize)> {
    if !slice.starts_with('[') {
        return None;
    }
    let (content, bracket_consumed) = match_balanced_delim(slice, '[', ']')?;
    if content.is_empty() || content.contains('\n') {
        return None;
    }
    let after_bracket = &slice[bracket_consumed..];
    if !after_bracket.starts_with('{') {
        return None;
    }
    let (attr_raw, brace_consumed) = match_balanced_delim(after_bracket, '{', '}')?;
    let color = extract_bracket_color_attr(&attr_raw)?;
    Some((color, content, bracket_consumed + brace_consumed))
}
