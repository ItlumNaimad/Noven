use super::ast::TableCell;
use super::parser::Parser;

pub struct TableParser;

struct IntermediateCell {
    raw_text: String,
    is_header: bool,
    colspan: usize,
    rowspan: usize,
    is_colspan_cont: bool,
    is_rowspan_cont: bool,
    origin_row: usize,
    origin_col: usize,
}

impl TableParser {
    pub fn parse_table(raw_rows: Vec<Vec<String>>, options: &str) -> Vec<Vec<TableCell>> {
        if raw_rows.is_empty() {
            return Vec::new();
        }

        let num_rows = raw_rows.len();
        let mut grid: Vec<Vec<IntermediateCell>> = Vec::new();
        let no_header = options.contains("no_header");

        // Faza 1: Wstępna alokacja i analiza komórek
        for (r, row) in raw_rows.iter().enumerate() {
            let mut row_cells = Vec::new();
            for (c, cell_str) in row.iter().enumerate() {
                let trimmed = cell_str.trim();

                let (is_header, text_after_header) = if trimmed.starts_with('!') && trimmed.ends_with('!') && trimmed.len() >= 2 {
                    (true, trimmed[1..trimmed.len() - 1].trim())
                } else if r == 0 && !no_header {
                    (true, trimmed)
                } else {
                    (false, trimmed)
                };

                let mut initial_colspan = 1;
                let is_standalone_colspan = text_after_header == "|>";
                let is_rowspan_cont = text_after_header == "|^";

                let text_after_colspan = if is_standalone_colspan {
                    ""
                } else if text_after_header.ends_with("|>") {
                    initial_colspan += 1;
                    text_after_header[..text_after_header.len() - 2].trim()
                } else {
                    text_after_header
                };

                let (starts_rowspan, clean_text) = if is_rowspan_cont {
                    (false, "")
                } else if text_after_colspan.ends_with(" v") {
                    (true, text_after_colspan[..text_after_colspan.len() - 2].trim())
                } else if text_after_colspan == "v" {
                    (true, "")
                } else {
                    (false, text_after_colspan)
                };

                row_cells.push(IntermediateCell {
                    raw_text: clean_text.to_string(),
                    is_header,
                    colspan: initial_colspan,
                    rowspan: if starts_rowspan { 1 } else { 1 },
                    is_colspan_cont: is_standalone_colspan,
                    is_rowspan_cont,
                    origin_row: r,
                    origin_col: c,
                });
            }
            grid.push(row_cells);
        }

        // Faza 2: Obsługa Colspan (|>) w poziomie
        for r in 0..num_rows {
            let num_cols = grid[r].len();
            for c in 0..num_cols {
                if grid[r][c].is_colspan_cont && c > 0 {
                    let mut prev_idx = c - 1;
                    while prev_idx > 0 && (grid[r][prev_idx].is_colspan_cont || grid[r][prev_idx].is_rowspan_cont) {
                        prev_idx -= 1;
                    }
                    grid[r][prev_idx].colspan += 1;
                }
            }
        }

        // Faza 3: Obsługa Rowspan (|^) w pionie
        for r in 0..num_rows {
            let num_cols = grid[r].len();
            for c in 0..num_cols {
                if grid[r][c].is_rowspan_cont && r > 0 {
                    let parent_row = grid[r - 1][c].origin_row;
                    let parent_col = grid[r - 1][c].origin_col;
                    grid[parent_row][parent_col].rowspan += 1;
                    grid[r][c].origin_row = parent_row;
                    grid[r][c].origin_col = parent_col;
                }
            }
        }

        // Faza 4: Konwersja na finalne TableCell z parsowaniem inline
        let mut final_rows = Vec::new();
        for r in 0..num_rows {
            let mut final_row = Vec::new();
            for c in 0..grid[r].len() {
                let cell = &grid[r][c];
                let is_cont = cell.is_colspan_cont || cell.is_rowspan_cont;
                let content = if is_cont {
                    Vec::new()
                } else {
                    Parser::parse_inline(&cell.raw_text)
                };

                final_row.push(TableCell {
                    is_header: cell.is_header,
                    colspan: cell.colspan,
                    rowspan: cell.rowspan,
                    is_continuation: is_cont,
                    content,
                });
            }
            final_rows.push(final_row);
        }

        final_rows
    }
}
