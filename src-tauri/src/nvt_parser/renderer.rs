use super::ast::AstNode;

pub struct Renderer;

impl Renderer {
    pub fn render(node: &AstNode) -> String {
        match node {
            AstNode::Document(nodes) => {
                nodes.iter().map(|n| Self::render(n)).collect::<Vec<String>>().join("\n")
            }
            AstNode::Heading(level, inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render(n)).collect::<String>();
                format!("<h{level}>{}</h{level}>", inner_html)
            }
            AstNode::Paragraph(inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render(n)).collect::<String>();
                format!("<p>{}</p>", inner_html)
            }
            AstNode::List(items) => {
                let items_html = items.iter().map(|n| Self::render(n)).collect::<Vec<String>>().join("\n");
                format!("<ul>\n{}\n</ul>", items_html)
            }
            AstNode::ListItem(inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render(n)).collect::<String>();
                format!("<li>{}</li>", inner_html)
            }
            AstNode::Checkbox(state, inline_nodes) => {
                let inner_html = inline_nodes.iter().map(|n| Self::render(n)).collect::<String>();
                let is_checked = state.trim() == "x";
                let checked_attr = if is_checked { "checked" } else { "" };
                let is_cancelled = state.trim() == "/";
                let style = if is_cancelled { "style=\"text-decoration: line-through; opacity: 0.7;\"" } else { "" };
                
                format!("<div class=\"nvt-checkbox\"><input type=\"checkbox\" disabled {}> <span {}>{}</span></div>", checked_attr, style, inner_html)
            }
            AstNode::HorizontalRule(params) => {
                format!("<hr class=\"nvt-hr\" data-params=\"{}\" />", params)
            }
            AstNode::CodeBlock(lang, code) => {
                format!("<pre><code class=\"language-{}\">{}</code></pre>", lang.trim(), html_escape(code))
            }
            AstNode::Table(rows) => {
                let mut html = String::from("<table class=\"nvt-table\">\n");
                for (i, row) in rows.iter().enumerate() {
                    html.push_str("  <tr>\n");
                    for cell in row {
                        let tag = if i == 0 { "th" } else { "td" }; // Pierwszy wiersz to nagłówek
                        let cell_html = cell.iter().map(|n| Self::render(n)).collect::<String>();
                        html.push_str(&format!("    <{tag}>{}</{tag}>\n", cell_html));
                    }
                    html.push_str("  </tr>\n");
                }
                html.push_str("</table>");
                html
            }
            AstNode::Text(content) => {
                html_escape(content)
            }
            AstNode::Bold(nodes) => {
                format!("<strong>{}</strong>", render_inlines(nodes))
            }
            AstNode::Italic(nodes) => {
                format!("<em>{}</em>", render_inlines(nodes))
            }
            AstNode::Strikethrough(nodes) => {
                format!("<del>{}</del>", render_inlines(nodes))
            }
            AstNode::Underline(nodes) => {
                format!("<u>{}</u>", render_inlines(nodes))
            }
            AstNode::SizePlus(level, nodes) => {
                let size_class = format!("nvt-size-plus-{}", level);
                format!("<span class=\"{}\">{}</span>", size_class, render_inlines(nodes))
            }
            AstNode::SizeMinus(level, nodes) => {
                let size_class = format!("nvt-size-minus-{}", level);
                format!("<span class=\"{}\">{}</span>", size_class, render_inlines(nodes))
            }
            AstNode::InlineCode(code) => {
                format!("<code>{}</code>", html_escape(code))
            }
        }
    }
}

fn render_inlines(nodes: &[AstNode]) -> String {
    nodes.iter().map(|n| Renderer::render(n)).collect::<String>()
}

fn html_escape(text: &str) -> String {
    text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
}
