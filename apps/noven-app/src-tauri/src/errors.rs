use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Błąd bazy danych: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("Nie znaleziono zasobu: {0}")]
    NotFound(String),

    #[error("Błąd walidacji: {0}")]
    Validation(String),

    #[error("Konflikt zasobów: {0}")]
    Conflict(String),

    #[error("Błąd wejścia/wyjścia: {0}")]
    Io(#[from] std::io::Error),

    #[error("Błąd autoryzacji: {0}")]
    Auth(String),

    #[error("Błąd synchronizacji: {0}")]
    Sync(String),

    #[error("Błąd wewnętrzny: {0}")]
    Internal(String),
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

impl From<String> for AppError {
    fn from(s: String) -> Self {
        AppError::Internal(s)
    }
}

impl From<&str> for AppError {
    fn from(s: &str) -> Self {
        AppError::Internal(s.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_app_error_serialization() {
        let err = AppError::NotFound("Task 123 nie istnieje".to_string());
        let json = serde_json::to_string(&err).unwrap();
        assert_eq!(json, "\"Nie znaleziono zasobu: Task 123 nie istnieje\"");
    }

    #[test]
    fn test_app_error_conversions() {
        let io_err = std::io::Error::new(std::io::ErrorKind::NotFound, "plik nie znaleziony");
        let app_err: AppError = io_err.into();
        assert!(matches!(app_err, AppError::Io(_)));

        let str_err: AppError = "błąd ogólny".into();
        assert!(matches!(str_err, AppError::Internal(_)));
    }
}
