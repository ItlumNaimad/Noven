pub mod client;
pub mod novus;

pub use client::{extract_tasks_from_note, generate_subtasks, query_llm, test_ai_connection};
pub use novus::{
    clean_user_query, normalize_spectrum_mode, run_novus_analysis, NovusContextStats,
    NovusRelatedNote, NovusRelatedTask, NovusResponse, NovusSuggestedTask,
};
