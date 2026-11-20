use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TaskAnnotation {
    pub id: Option<String>,
    pub column: Option<String>,
    pub priority: Option<String>,
    pub group: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Token {
    Heading(u8, String, Option<String>), // level, content, optional @id{...}
    Text(String),
    Bold(String),              // *{...}
    Italic(String),            // _{...}
    Strikethrough(String),     // ~{...}
    Underline(String),         // __{...}
    SizePlus(u8, String),      // +{...}, ++{...}, +++{...}
    SizeMinus(u8, String),     // -{...}, --{...}, ---{...}
    InlineCode(String),        // `...`
    CodeBlock(String, String), // language/params, code content
    ListItem {
        indent: usize,
        content: String,
    },
    EnumItem {
        indent: usize,
        num: u32,
        content: String,
    },
    Checkbox {
        indent: usize,
        state: String,         // " ", "x", "/", "~"
        content: String,
        task_annotation: Option<TaskAnnotation>,
    },
    Table {
        options: String,
        rows: Vec<Vec<String>>,
    },
    Callout {
        kind: String,          // "note", "warn", "error", "tip", "box"
        options: String,
        content: String,
    },
    LiveWidget {
        widget_type: String,   // "bar_graph", "circle_graph", "progress_bar", "burndown", "kanban", "task_list", "calendar"
        params: String,
    },
    LiveEvent(String),         // @event{short_id|id=...|title}
    PointLink(String),         // p{slug}
    RawBlock(String),          // raw{s} ... raw{e}
    HorizontalRule(String),    // params
    VerticalRule(String),      // params
    ColoredText {
        color: String,
        content: String,
    },
    TextAlign {
        align: String,
        content: String,
    },
    MermaidBlock(String),
    ModuleHeader(String),
    FontBase(u8),
    Newline,
    LineBreak,
    Eof,
}
