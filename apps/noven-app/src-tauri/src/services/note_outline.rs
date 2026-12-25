use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutlineHeading {
    pub level: u8,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub anchor: Option<String>,
    pub line: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutlineAnchor {
    pub id: String,
    pub line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heading: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteOutline {
    pub content_hash: String,
    pub line_count: usize,
    pub headings: Vec<OutlineHeading>,
    pub anchors: Vec<OutlineAnchor>,
}

/// Extracts all `@id{slug}` anchors from a single line, returning the cleaned line
/// (with `@id{...}` tokens removed and whitespace collapsed) and extracted slugs.
fn extract_id_anchors(line: &str) -> (String, Vec<String>) {
    let mut cleaned = String::with_capacity(line.len());
    let mut anchors = Vec::new();
    let mut rest = line;

    while let Some(pos) = rest.find("@id{") {
        cleaned.push_str(&rest[..pos]);
        let after_prefix = &rest[pos + 4..];
        if let Some(end_brace) = after_prefix.find('}') {
            let slug = after_prefix[..end_brace].trim();
            if !slug.is_empty() {
                anchors.push(slug.to_string());
            }
            rest = &after_prefix[end_brace + 1..];
        } else {
            // Unclosed `@id{` — preserve verbatim and stop scanning
            cleaned.push_str(&rest[pos..]);
            rest = "";
            break;
        }
    }

    cleaned.push_str(rest);
    let normalized = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    (normalized, anchors)
}

fn parse_heading_line(line: &str) -> Option<(u8, String, Vec<String>)> {
    let trimmed = line.trim_start();
    if !trimmed.starts_with('#') {
        return None;
    }

    let level = trimmed.bytes().take_while(|&b| b == b'#').count();
    if level == 0 || level > 4 || trimmed.as_bytes().get(level) != Some(&b' ') {
        return None;
    }

    let raw_title = trimmed[level + 1..].trim();
    let (clean_title, anchors) = extract_id_anchors(raw_title);
    Some((level as u8, clean_title, anchors))
}

/// Extracts Markdown/NVT headings (`#`–`####`), `@id{slug}` anchors, 1-based line numbers,
/// and the MD5 `content_hash` (matching `db/notes.rs`). Headings and anchors inside fenced
/// code blocks (```` ``` ````) and NVT raw/code/mermaid blocks are ignored.
pub fn extract_note_outline(content: &str) -> NoteOutline {
    let content_hash = format!("{:x}", md5::compute(content));
    let mut headings = Vec::new();
    let mut anchors = Vec::new();
    let mut line_count = 0usize;

    let mut in_fenced_code = false;
    let mut nvt_block_end: Option<&str> = None;

    for (idx, line) in content.lines().enumerate() {
        line_count = idx + 1;
        let line_no = idx + 1;
        let trimmed = line.trim();

        if nvt_block_end.is_none() && trimmed.starts_with("```") {
            in_fenced_code = !in_fenced_code;
            continue;
        }

        if !in_fenced_code {
            if let Some(end_marker) = nvt_block_end {
                if trimmed == end_marker || (end_marker == "code{}" && trimmed == "code{e}") {
                    nvt_block_end = None;
                }
                continue;
            }
            if trimmed.starts_with("code{")
                && !trimmed.starts_with("code{}")
                && !trimmed.starts_with("code{e}")
            {
                nvt_block_end = Some("code{}");
                continue;
            }
            if trimmed == "raw{s}" {
                nvt_block_end = Some("raw{e}");
                continue;
            }
            if trimmed == "mermaid{s}" {
                nvt_block_end = Some("mermaid{e}");
                continue;
            }
        }

        if in_fenced_code || nvt_block_end.is_some() {
            continue;
        }

        if let Some((level, clean_title, line_anchors)) = parse_heading_line(line) {
            let primary_anchor = line_anchors.first().cloned();
            for slug in line_anchors {
                anchors.push(OutlineAnchor {
                    id: slug,
                    line: line_no,
                    heading: Some(clean_title.clone()),
                });
            }
            headings.push(OutlineHeading {
                level,
                title: clean_title,
                anchor: primary_anchor,
                line: line_no,
            });
        } else if line.contains("@id{") {
            let (_, line_anchors) = extract_id_anchors(line);
            for slug in line_anchors {
                anchors.push(OutlineAnchor {
                    id: slug,
                    line: line_no,
                    heading: None,
                });
            }
        }
    }

    NoteOutline {
        content_hash,
        line_count,
        headings,
        anchors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_empty_note_outline_and_stable_hash() {
        let o1 = extract_note_outline("");
        let o2 = extract_note_outline("");
        assert_eq!(o1, o2);
        assert_eq!(o1.line_count, 0);
        assert!(o1.headings.is_empty());
        assert!(o1.anchors.is_empty());
        assert_eq!(o1.content_hash, "d41d8cd98f00b204e9800998ecf8427e");
    }

    #[test]
    fn test_headings_anchors_and_line_numbers() {
        let doc = "\
# Main Title @id{main}
Intro paragraph.

## Section One @id{sec-1}
Body text with @id{inline-point} anchor.

### Subsection
#### Deep Heading
##### Too Deep Ignored
#NotAHeading
";
        let outline = extract_note_outline(doc);
        assert_eq!(outline.line_count, 10);
        assert_eq!(outline.headings.len(), 4);

        assert_eq!(
            outline.headings[0],
            OutlineHeading {
                level: 1,
                title: "Main Title".to_string(),
                anchor: Some("main".to_string()),
                line: 1,
            }
        );
        assert_eq!(
            outline.headings[1],
            OutlineHeading {
                level: 2,
                title: "Section One".to_string(),
                anchor: Some("sec-1".to_string()),
                line: 4,
            }
        );
        assert_eq!(outline.headings[2].level, 3);
        assert_eq!(outline.headings[2].line, 7);
        assert_eq!(outline.headings[2].anchor, None);
        assert_eq!(outline.headings[3].level, 4);
        assert_eq!(outline.headings[3].line, 8);

        assert_eq!(outline.anchors.len(), 3);
        assert_eq!(outline.anchors[0].id, "main");
        assert_eq!(outline.anchors[0].heading.as_deref(), Some("Main Title"));
        assert_eq!(outline.anchors[1].id, "sec-1");
        assert_eq!(outline.anchors[2].id, "inline-point");
        assert_eq!(outline.anchors[2].line, 5);
        assert_eq!(outline.anchors[2].heading, None);
    }

    #[test]
    fn test_ignores_headings_and_anchors_in_code_blocks() {
        let doc = "\
# Real Heading
```markdown
# Fake Heading @id{fake-1}
## Another Fake
```
code{rust}
# Rust comment @id{fake-2}
code{}
raw{s}
## Raw fake
raw{e}
## Real Second @id{real-2}
";
        let outline = extract_note_outline(doc);
        assert_eq!(outline.headings.len(), 2);
        assert_eq!(outline.headings[0].title, "Real Heading");
        assert_eq!(outline.headings[0].line, 1);
        assert_eq!(outline.headings[1].title, "Real Second");
        assert_eq!(outline.headings[1].line, 12);
        assert_eq!(outline.anchors.len(), 1);
        assert_eq!(outline.anchors[0].id, "real-2");
    }

    #[test]
    fn test_content_hash_matches_md5_convention() {
        let sample = "# Architektura\nZażółć gęślą jaźń @id{pl}";
        let expected = format!("{:x}", md5::compute(sample));
        let outline = extract_note_outline(sample);
        assert_eq!(outline.content_hash, expected);
    }
}
