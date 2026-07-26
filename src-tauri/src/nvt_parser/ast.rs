#[derive(Debug, Clone)]
pub enum AstNode {
    Document(Vec<AstNode>),
    Heading(u8, Vec<AstNode>), //czym służy zmiana na Vec<AstNode>?
    Paragraph(Vec<AstNode>),
    List(Vec<AstNode>),
    ListItem(Vec<AstNode>),
    Checkbox(String, Vec<AstNode>),
    HorizontalRule(String),
    CodeBlock(String, String),
    Table(Vec<Vec<Vec<AstNode>>>), // Zewnętrzny Vec to wiersze, wewnętrzny to komórki, najgłębszy to węzły inline
    // Inline nodes
    Text(String),
    Bold(Vec<AstNode>),
    Italic(Vec<AstNode>),
    Strikethrough(Vec<AstNode>),
    Underline(Vec<AstNode>),
    SizePlus(u8, Vec<AstNode>),
    SizeMinus(u8, Vec<AstNode>),
    InlineCode(String),
}
