use std::path::{Path, PathBuf};

use byckr_vfs as fs;

use super::ToolMarker;
use crate::{NativeStorageError, NativeStorageErrorCode};

/// `<volume root>/.byckr`: the one hidden folder that holds everything BYCKR
/// keeps on a volume (ADR 0036). BYCKR never writes into a folder it did not
/// make: a folder that is not empty and has no marker is refused with
/// `ENOTBYCKRROOT`.
///
/// This type does not check that its parent is a volume root. The drive rule
/// checks that when a root is admitted.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ToolFolder {
    path: PathBuf,
    marker: ToolMarker,
}

impl ToolFolder {
    /// The name of the folder.
    pub const NAME: &'static str = ".byckr";
    /// The name of the marker file in the folder.
    pub const MARKER_FILE: &'static str = "format.json";
    const SCRATCH_ENDING: &'static str = ".tmp";

    /// The path of the tool folder in `parent`.
    #[must_use]
    pub fn path_in(parent: &Path) -> PathBuf {
        parent.join(Self::NAME)
    }

    /// Make the tool folder in `parent`, or open it when it is ready.
    /// `parent` must exist. It does not need to be writable when the folder
    /// is there.
    ///
    /// When several programs do this at the same time, one marker wins and
    /// all of them return it. The steps are safe to repeat after a crash.
    ///
    /// # Errors
    ///
    /// Returns `ENOTBYCKRROOT` for a folder BYCKR did not make,
    /// `ENATIVE_WRONG_TYPE` when the path is a file or a link,
    /// `ENATIVE_METADATA` for a damaged or unknown marker or a bad
    /// `created_by`, and `ENATIVE_IO` when the folder or its marker cannot be
    /// made.
    pub fn make(parent: &Path, created_by: &str) -> Result<Self, NativeStorageError> {
        let new_marker = ToolMarker::new(created_by)?;
        let path = Self::path_in(parent);
        Self::make_folder(&path)?;
        let recorded = ToolMarker::read(&Self::marker_path(&path))?;
        let marker = Self::recorded_or_new(&path, recorded, &new_marker)?;
        Ok(Self { path, marker })
    }

    /// Open the tool folder in `parent`. This writes nothing.
    ///
    /// # Errors
    ///
    /// Returns `ENATIVE_IO` when the folder does not exist or cannot be read,
    /// `ENOTBYCKRROOT` when it has no marker, `ENATIVE_WRONG_TYPE` when the
    /// path is a file or a link, and `ENATIVE_METADATA` for a damaged or
    /// unknown marker.
    pub fn open(parent: &Path) -> Result<Self, NativeStorageError> {
        let path = Self::path_in(parent);
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| Self::cannot_open(&path, NativeStorageError::io(error)))?;
        Self::require_folder(&path, &metadata)?;
        let marker = Self::read_marker(&path)?;
        Ok(Self { path, marker })
    }

    /// The path of the tool folder.
    #[must_use]
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The marker the folder holds.
    #[must_use]
    pub fn marker(&self) -> &ToolMarker {
        &self.marker
    }

    fn marker_path(path: &Path) -> PathBuf {
        path.join(Self::MARKER_FILE)
    }

    fn make_folder(path: &Path) -> Result<(), NativeStorageError> {
        match fs::create_dir(path) {
            Ok(()) => crate::write::sync_parent(path),
            Err(error) => Self::use_existing_folder(path, error),
        }
    }

    fn use_existing_folder(
        path: &Path,
        create_error: std::io::Error,
    ) -> Result<(), NativeStorageError> {
        match fs::symlink_metadata(path) {
            Ok(metadata) => Self::require_folder(path, &metadata),
            Err(_) => Err(Self::cannot_make(
                path,
                NativeStorageError::io(create_error),
            )),
        }
    }

    fn require_folder(path: &Path, metadata: &fs::Metadata) -> Result<(), NativeStorageError> {
        if !metadata.is_dir() {
            return Err(NativeStorageError::new(
                NativeStorageErrorCode::WrongType,
                format!("{} is not a folder", path.display()),
            ));
        }
        Ok(())
    }

    fn recorded_or_new(
        path: &Path,
        recorded: Option<ToolMarker>,
        new_marker: &ToolMarker,
    ) -> Result<ToolMarker, NativeStorageError> {
        match recorded {
            Some(recorded) => Ok(recorded),
            None => Self::record_marker(path, new_marker),
        }
    }

    fn record_marker(
        path: &Path,
        new_marker: &ToolMarker,
    ) -> Result<ToolMarker, NativeStorageError> {
        Self::refuse_foreign_folder(path)?;
        new_marker
            .write_if_missing(&Self::marker_path(path))
            .map_err(|error| Self::cannot_make(path, error))?;
        Self::read_marker(path)
    }

    fn read_marker(path: &Path) -> Result<ToolMarker, NativeStorageError> {
        ToolMarker::read(&Self::marker_path(path))?.ok_or_else(|| Self::foreign(path))
    }

    fn refuse_foreign_folder(path: &Path) -> Result<(), NativeStorageError> {
        if Self::holds_foreign_entries(path)? {
            Self::read_marker(path)?;
        }
        Ok(())
    }

    fn holds_foreign_entries(path: &Path) -> Result<bool, NativeStorageError> {
        let entries = fs::read_dir(path)
            .map_err(|error| Self::cannot_open(path, NativeStorageError::io(error)))?;
        for entry in entries {
            let entry = entry.map_err(NativeStorageError::io)?;
            if !Self::is_marker_name(&entry.file_name().to_string_lossy()) {
                return Ok(true);
            }
        }
        Ok(false)
    }

    fn is_marker_name(name: &str) -> bool {
        name.strip_prefix(Self::MARKER_FILE)
            .is_some_and(|ending| ending.is_empty() || Self::is_scratch_ending(ending))
    }

    fn is_scratch_ending(ending: &str) -> bool {
        ending.starts_with('.') && ending.ends_with(Self::SCRATCH_ENDING)
    }

    fn foreign(path: &Path) -> NativeStorageError {
        NativeStorageError::new(
            NativeStorageErrorCode::NotByckrRoot,
            format!(
                "{} is not a BYCKR folder: it has no {}. BYCKR does not write into a folder it \
                 did not make.",
                path.display(),
                Self::MARKER_FILE
            ),
        )
    }

    fn cannot_make(path: &Path, error: NativeStorageError) -> NativeStorageError {
        NativeStorageError {
            message: format!(
                "BYCKR cannot make or write its folder {}: {}. On a protected volume an \
                 administrator makes this folder once and gives it to the user who runs BYCKR.",
                path.display(),
                error.message
            ),
            ..error
        }
    }

    fn cannot_open(path: &Path, error: NativeStorageError) -> NativeStorageError {
        NativeStorageError {
            message: format!(
                "BYCKR cannot open its folder {}: {}",
                path.display(),
                error.message
            ),
            ..error
        }
    }
}
