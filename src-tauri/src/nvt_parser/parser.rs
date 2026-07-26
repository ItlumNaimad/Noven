use super::ast::AstNode;
use super::tokens::Token;

pub struct Parser;

impl Parser {
    pub fn parse(tokens: Vec<Token>) -> AstNode {
        let mut nodes = Vec::new();
        let mut current_list = Vec::new();
        let mut current_table = Vec::new();

        let mut commit_collections = |nodes: &mut Vec<AstNode>, list: &mut Vec<AstNode>, table: &mut Vec<Vec<Vec<AstNode>>>| {
            if !list.is_empty() {
                nodes.push(AstNode::List(list.clone()));
                list.clear();
            }
            if !table.is_empty() {
                nodes.push(AstNode::Table(table.clone()));
                table.clear();
            }
        };

        for token in tokens {
            match token {
                Token::ListItem(content) => {
                    commit_collections(&mut nodes, &mut Vec::new(), &mut current_table);
                    current_list.push(AstNode::ListItem(Self::parse_inline(&content)));
                }
                Token::TableRow(cells) => {
                    commit_collections(&mut nodes, &mut current_list, &mut Vec::new());
                    let parsed_cells = cells.into_iter().map(|c| Self::parse_inline(&c)).collect();
                    current_table.push(parsed_cells);
                }
                other => {
                    commit_collections(&mut nodes, &mut current_list, &mut current_table);
                    
                    match other {
                        Token::Heading(level, content) => {
                            nodes.push(AstNode::Heading(level, Self::parse_inline(&content)));
                        }
                        Token::Text(content) => {
                            nodes.push(AstNode::Paragraph(Self::parse_inline(&content)));
                        }
                        Token::Checkbox(state, content) => {
                            nodes.push(AstNode::Checkbox(state, Self::parse_inline(&content)));
                        }
                        Token::HorizontalRule(params) => {
                            nodes.push(AstNode::HorizontalRule(params));
                        }
                        Token::CodeBlock(lang, code) => {
                            nodes.push(AstNode::CodeBlock(lang, code));
                        }
                        Token::Bold(c) => nodes.push(AstNode::Paragraph(vec![AstNode::Bold(Self::parse_inline(&c))])),
                        Token::Italic(c) => nodes.push(AstNode::Paragraph(vec![AstNode::Italic(Self::parse_inline(&c))])),
                        Token::Strikethrough(c) => nodes.push(AstNode::Paragraph(vec![AstNode::Strikethrough(Self::parse_inline(&c))])),
                        Token::Underline(c) => nodes.push(AstNode::Paragraph(vec![AstNode::Underline(Self::parse_inline(&c))])),
                        Token::SizePlus(lvl, c) => nodes.push(AstNode::Paragraph(vec![AstNode::SizePlus(lvl, Self::parse_inline(&c))])),
                        Token::SizeMinus(lvl, c) => nodes.push(AstNode::Paragraph(vec![AstNode::SizeMinus(lvl, Self::parse_inline(&c))])),
                        Token::InlineCode(c) => nodes.push(AstNode::Paragraph(vec![AstNode::InlineCode(c)])),
                        _ => {}
                    }
                }
            }
        }
        
        commit_collections(&mut nodes, &mut current_list, &mut current_table);
        AstNode::Document(nodes)
    }

    pub fn parse_inline(text: &str) -> Vec<AstNode> {
        let mut lexer = super::lexer::Lexer::new(text);
        let tokens = lexer.tokenize();
        let mut nodes = Vec::new();
        for t in tokens {
            match t {
                Token::Text(c) => nodes.push(AstNode::Text(c)),
                Token::Bold(c) => nodes.push(AstNode::Bold(Self::parse_inline(&c))),
                Token::Italic(c) => nodes.push(AstNode::Italic(Self::parse_inline(&c))),
                Token::Strikethrough(c) => nodes.push(AstNode::Strikethrough(Self::parse_inline(&c))),
                Token::Underline(c) => nodes.push(AstNode::Underline(Self::parse_inline(&c))),
                Token::SizePlus(lvl, c) => nodes.push(AstNode::SizePlus(lvl, Self::parse_inline(&c))),
                Token::SizeMinus(lvl, c) => nodes.push(AstNode::SizeMinus(lvl, Self::parse_inline(&c))),
                Token::InlineCode(c) => nodes.push(AstNode::InlineCode(c)),
                _ => {}
            }
        }
        nodes
    }
}
