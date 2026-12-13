use serde::{Deserialize, Serialize};
use std::fmt;
use std::str::FromStr;

/// Identyfikacja źródła pochodzenia zmiany w systemie zgodnie ze specyfikacją AGENTS.md (P4)
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Ui,
    Freebuff,
    Kimi,
    Antigravity,
    Qodex,
    Novus,
    NvtEditor,
    Mcp,
    NovenIde,
    System,
}

impl fmt::Display for Source {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            Source::Ui => "ui",
            Source::Freebuff => "freebuff",
            Source::Kimi => "kimi",
            Source::Antigravity => "antigravity",
            Source::Qodex => "qodex",
            Source::Novus => "novus",
            Source::NvtEditor => "nvt_editor",
            Source::Mcp => "mcp",
            Source::NovenIde => "noven_ide",
            Source::System => "system",
        };
        write!(f, "{}", s)
    }
}

impl FromStr for Source {
    type Err = std::convert::Infallible;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let lower = s.trim().to_ascii_lowercase();
        Ok(match lower.as_str() {
            "ui" => Source::Ui,
            "freebuff" => Source::Freebuff,
            "kimi" => Source::Kimi,
            "antigravity" => Source::Antigravity,
            "qodex" => Source::Qodex,
            "novus" => Source::Novus,
            "nvt_editor" | "nvt" => Source::NvtEditor,
            "mcp" => Source::Mcp,
            "noven_ide" | "noven-ide" | "ide" => Source::NovenIde,
            _ => Source::System,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_source_display_and_parse_including_noven_ide() {
        assert_eq!(Source::Ui.to_string(), "ui");
        assert_eq!(Source::NovenIde.to_string(), "noven_ide");
        assert_eq!("noven_ide".parse::<Source>().unwrap(), Source::NovenIde);
        assert_eq!("noven-ide".parse::<Source>().unwrap(), Source::NovenIde);
        assert_eq!("ide".parse::<Source>().unwrap(), Source::NovenIde);
        assert_eq!("freebuff".parse::<Source>().unwrap(), Source::Freebuff);
        assert_eq!("mcp".parse::<Source>().unwrap(), Source::Mcp);
        assert_eq!("unknown".parse::<Source>().unwrap(), Source::System);
    }
}
