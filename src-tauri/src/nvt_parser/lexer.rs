use super::tokens::Token;

pub struct Lexer<'a> {
    input: &'a str,
    pos: usize,
}

impl<'a> Lexer<'a> {
    pub fn new(input: &'a str) -> Self {
        Self { input, pos: 0 }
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

            // 2. Block elements (tylko na początku linii)
            let is_start_of_line = self.pos == 0 || self.input.as_bytes()[self.pos - 1] == b'\n';

            if is_start_of_line {
                // Horizontal Rule z parametrami
                if current_slice.starts_with("---") {
                    let end_of_line = self.find_next('\n');
                    let line = &self.input[self.pos..end_of_line];
                    self.pos = end_of_line;
                    
                    let params = if line.starts_with("---{") && line.ends_with("}") {
                        line[4..line.len()-1].to_string()
                    } else {
                        String::new()
                    };
                    tokens.push(Token::HorizontalRule(params));
                    continue;
                }

                // Code block
                if current_slice.starts_with("code{") {
                    let end_brace = self.find_next('}');
                    let params = self.input[self.pos + 5..end_brace].to_string();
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
                    tokens.push(Token::CodeBlock(params, code_content));
                    continue;
                }

                // Nagłówki
                if current_slice.starts_with('#') {
                    let mut level = 0;
                    let mut temp_pos = self.pos;
                    while temp_pos < self.input.len() && self.input.as_bytes()[temp_pos] == b'#' {
                        level += 1;
                        temp_pos += 1;
                    }
                    if temp_pos < self.input.len() && self.input.as_bytes()[temp_pos] == b' ' {
                        self.pos = temp_pos + 1;
                        let content = self.read_until('\n');
                        tokens.push(Token::Heading(level as u8, content));
                        continue;
                    }
                }

                // Checkboxy
                if current_slice.starts_with("+[") {
                    if let Some(end) = current_slice.find(']') {
                        let state = &current_slice[2..end];
                        self.pos += end + 1;
                        if self.pos < self.input.len() && self.input.as_bytes()[self.pos] == b' ' {
                            self.pos += 1;
                        }
                        let content = self.read_until('\n');
                        tokens.push(Token::Checkbox(state.to_string(), content));
                        continue;
                    }
                }

                // Elementy list
                if current_slice.starts_with("- ") {
                    self.pos += 2;
                    let content = self.read_until('\n');
                    tokens.push(Token::ListItem(content));
                    continue;
                }
                
                // Tabele
                if current_slice.starts_with("| ") {
                    let line = self.read_until('\n');
                    let cells: Vec<String> = line.split('|')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                    tokens.push(Token::TableRow(cells));
                    continue;
                }
            }

            // 3. Elementy Inline i Tekst
            if current_slice.starts_with("*{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::Bold(inner));
                    continue;
                }
            }
            if current_slice.starts_with("_{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::Italic(inner));
                    continue;
                }
            }
            if current_slice.starts_with("~{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::Strikethrough(inner));
                    continue;
                }
            }
            if current_slice.starts_with("__{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    tokens.push(Token::Underline(inner));
                    continue;
                }
            }
            if current_slice.starts_with("+++{") {
                if let Some(inner) = self.extract_bracketed(4) {
                    tokens.push(Token::SizePlus(3, inner));
                    continue;
                }
            }
            if current_slice.starts_with("++{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    tokens.push(Token::SizePlus(2, inner));
                    continue;
                }
            }
            if current_slice.starts_with("+{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::SizePlus(1, inner));
                    continue;
                }
            }
            if current_slice.starts_with("---{") && !is_start_of_line {
                if let Some(inner) = self.extract_bracketed(4) {
                    tokens.push(Token::SizeMinus(3, inner));
                    continue;
                }
            }
            if current_slice.starts_with("--{") {
                if let Some(inner) = self.extract_bracketed(3) {
                    tokens.push(Token::SizeMinus(2, inner));
                    continue;
                }
            }
            if current_slice.starts_with("-{") {
                if let Some(inner) = self.extract_bracketed(2) {
                    tokens.push(Token::SizeMinus(1, inner));
                    continue;
                }
            }
            if current_slice.starts_with('`') {
                self.pos += 1;
                let end = self.find_next('`');
                let code = self.input[self.pos..end].to_string();
                self.pos = end + 1;
                tokens.push(Token::InlineCode(code));
                continue;
            }

            // Normalny tekst wczytywany partiami
            let mut text = String::new();
            while self.pos < self.input.len() {
                let rest = &self.input[self.pos..];
                let c = rest.chars().next().unwrap();
                if c == '\n' {
                    break;
                }
                
                if rest.starts_with("*{") || rest.starts_with("_{") || rest.starts_with("~{") || 
                   rest.starts_with("__{") || rest.starts_with("+{") || rest.starts_with("++{") || 
                   rest.starts_with("+++{") || rest.starts_with("-{") || rest.starts_with("--{") || 
                   (rest.starts_with("---{") && !is_start_of_line) || rest.starts_with('`') {
                    break;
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

    fn read_until(&mut self, delimiter: char) -> String {
        let start = self.pos;
        while self.pos < self.input.len() {
            let slice = &self.input[self.pos..];
            let c = slice.chars().next().unwrap();
            if c == delimiter {
                break;
            }
            self.pos += c.len_utf8();
        }
        self.input[start..self.pos].to_string()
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
                    self.pos = i + 1; // } to zawsze 1 bajt
                    return Some(content);
                }
            }
            i += c.len_utf8();
        }
        None
    }
}
