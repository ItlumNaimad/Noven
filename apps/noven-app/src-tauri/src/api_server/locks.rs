pub use noven_core::locks::{
    acquire_lock, get_lock, is_resource_locked, list_active_locks, release_lock, LockEntry,
};

#[cfg(test)]
mod tests {
    use super::*;
    use noven_core::locks::resource_to_filename;

    #[test]
    fn test_resource_to_filename() {
        assert_eq!(
            resource_to_filename("src-tauri/src/nvt_parser/"),
            "src-tauri_src_nvt_parser.lock.json"
        );
        assert_eq!(
            resource_to_filename("noven-api-tests.json"),
            "noven-api-tests.json.lock.json"
        );
        assert_eq!(resource_to_filename(""), "root.lock.json");
    }

    #[test]
    fn test_acquire_and_release_lock_lifecycle() {
        let test_res = "test/resource/spec.md";
        let locked_by = "kimi";

        // 1. Zdobądź blokadę
        let lock = acquire_lock(test_res, locked_by, Some(3600), false)
            .expect("Powinno udać się zdobyć blokadę");
        assert_eq!(lock.resource, test_res);
        assert_eq!(lock.locked_by, locked_by);

        // 2. Próba zdobycia przez innego agenta powinna zwrócić błąd konfliktu
        let conflict = acquire_lock(test_res, "freebuff", Some(3600), false);
        assert!(conflict.is_err());
        assert!(conflict.unwrap_err().contains("jest obecnie zablokowany"));

        // 3. Wymuszenie (--force) powinno nadpisać blokadę
        let forced = acquire_lock(test_res, "freebuff", Some(3600), true)
            .expect("Force powinno nadpisać lock");
        assert_eq!(forced.locked_by, "freebuff");

        // 4. Zwolnij blokadę
        let released = release_lock(test_res, Some("freebuff"), false)
            .expect("Powinno udać się zwolnić blokadę");
        assert!(released);

        // 5. Po zwolnieniu powtórne sprawdzenie
        let after = get_lock(test_res);
        assert!(after.is_none());
    }
}
