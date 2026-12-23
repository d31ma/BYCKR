use std::path::Path;

use byckr_identity::Identity;
use byckr_storage_native::{DatabaseKey, NativeRoot, NewDatabase};

use crate::{Error, OpenOptions};

/// What kind of new `.vdbx` database [`DatabaseCreation::create`] makes
/// (ADR 0016, ADR 0021, ADR 0026).
#[derive(Debug)]
pub enum DatabaseCreation {
    /// Not encrypted and with no identities: anyone who can read the file
    /// reads it. Only when the application asks for it (ADR 0021 Q2).
    Plain,
    /// Encrypted, with `admin` as its admin and trust anchor, and every
    /// record signed (ADR 0021).
    Protected(Identity),
    /// Encrypted with a key the application holds, and no identities: the
    /// shared-key format of ADR 0016 section 9 (ADR 0026 section 9).
    Encrypted(DatabaseKey),
}

impl DatabaseCreation {
    /// Make the database at `path`, where the process may keep a root. An
    /// existing file is never replaced.
    ///
    /// # Errors
    ///
    /// Fails when `path` exists or is not a `.vdbx` path, when the folder
    /// cannot be written, or when the admin's key cannot sign or wrap.
    pub fn create(&self, path: &Path) -> Result<(), Error> {
        self.create_with_options(path, &OpenOptions::default())
    }

    /// As [`Self::create`], where an open with `options` may keep a root:
    /// with [`OpenOptions::with_app_id`] the file may be in the app's own
    /// data folder. Only the app id of `options` counts here.
    ///
    /// # Errors
    ///
    /// As [`Self::create`], and `ESYSTEMDISK` for a path on the system disk
    /// outside the app's data folder.
    pub fn create_with_options(&self, path: &Path, options: &OpenOptions) -> Result<(), Error> {
        let placement = options.placement.as_ref();
        NativeRoot::create_database_placed(path, self.new_database(), placement)?;
        Ok(())
    }

    fn new_database(&self) -> NewDatabase<'_> {
        match self {
            DatabaseCreation::Plain => NewDatabase::Plain,
            DatabaseCreation::Protected(admin) => NewDatabase::Protected(admin),
            DatabaseCreation::Encrypted(key) => NewDatabase::Encrypted(key),
        }
    }
}
