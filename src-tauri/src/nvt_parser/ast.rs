use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableCell {
    pub is_header: bool,
    pub colspan: usize,
    pub rowspan: usize,
    pub is_continuation: bool,
    pub content: Vec<AstNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum AstNode {
    Document(Vec<AstNode>),
    Heading {
        level: u8,
        slug: String,
        custom_id: Option<String>,
        content: Vec<AstNode>,
    },
    Paragraph(Vec<AstNode>),
    List(Vec<AstNode>),
    ListItem(Vec<AstNode>),
    EnumList(Vec<AstNode>),
    EnumItem(u32, Vec<AstNode>),
    Checkbox {
        indent: usize,
        state: String,
        content: Vec<AstNode>,
        task_id: Option<String>,
        is_live_task: bool,
    },
    HorizontalRule(String),
    VerticalRule(String),
    CodeBlock(String, String),
    Table {
        options: String,
        rows: Vec<Vec<TableCell>>,
    },
    Callout {
        kind: String, // "note", "warn", "error", "tip", "box"
        title: String,
        options: String,
        content: Vec<AstNode>,
    },
    LiveWidget {
        widget_type: String,
        params: String,
    },
    LiveEvent(String),
    PointLink(String),
    RawBlock(String),
    ModuleHeader(String),
    FontBase(u8),
    
    // Inline nodes
    Text(String),
    LineBreak,
    Bold(Vec<AstNode>),
    Italic(Vec<AstNode>),
    Strikethrough(Vec<AstNode>),
    Underline(Vec<AstNode>),
    SizePlus(u8, Vec<AstNode>),
    SizeMinus(u8, Vec<AstNode>),
    InlineCode(String),
    ColoredText {
        color: String,
        content: Vec<AstNode>,
    },
    TextAlign {
        align: String,
        content: Vec<AstNode>,
    },
    MermaidBlock(String),
}
