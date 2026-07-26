#[derive(Debug, Clone, PartialEq)]
pub enum Token {
    Heading(u8, String),
    Text(String),
    Bold(String),              // *{...}
    Italic(String),            // _{...}
    Strikethrough(String),     // ~{...}
    Underline(String),         // __{...}
    SizePlus(u8, String),      // +{...}, ++{...}, +++{...}
    SizeMinus(u8, String),     // -{...}, --{...}, ---{...}
    InlineCode(String),        // `...`
    CodeBlock(String, String), // Język/parametry, Kod
    ListItem(String),          
    Checkbox(String, String),  // Stan (np. " ", "x", "/"), Treść
    RawBlock(String),          // raw{s} ... raw{e}
    HorizontalRule(String),    // Parametry (opcjonalne)
    TableRow(Vec<String>),     // Komórki w wierszu tabeli
    Newline,
    Eof,
}
