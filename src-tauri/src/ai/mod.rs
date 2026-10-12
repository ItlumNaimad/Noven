pub mod client;
pub mod novus;

pub use client::{extract_tasks_from_note, generate_subtasks, query_llm, test_ai_connection};
pub use novus::{run_novus_analysis, NovusResponse, NovusRelatedNote, NovusRelatedTask, NovusSuggestedTask};
