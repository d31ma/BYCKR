use std::io::ErrorKind;
use std::path::Path;
use std::time::Duration;

use byckr_vfs as fs;
use serde::{Deserialize, Serialize};

use super::MarkerFile;
use crate::{NativeStorageError, NativeStorageErrorCode};

/// `<volume root>/.byckr/format.json`: proves that BYCKR made the tool folder
/// (ADR 0036 section 4). It is written once and never replaced.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToolMarker {
    format: String,
    volume_id: String,
    created_by: String,
}

impl ToolMarker {
    /// The tool and the layout number this marker names.
    pub const FORMAT: &'static str = "byckr.tool-folder.v1";
    const MAX_CREATED_BY_BYTES: usize = 64;
    const VOLUME_ID_BYTES: usize = 16;
    const VOLUME_ID_LENGTH: usize = 2 * Self::VOLUME_ID_BYTES;
    const READ_PAUSES: u32 = 50;
    const READ_PAUSE: Duration = Duration::from_millis(20);

    /// A marker with a new random volume id, for a tool folder made by BYCKR
    /// version `created_by`.
    ///
    /// # Errors
    ///
    /// Returns `ENATIVE_METADATA` when `created_by` is empty or longer than
    /// 64 bytes, and `ENATIVE_IO` when the system gives no random bytes.
    pub fn new(created_by: &str) -> Result<Self, NativeStorageError> {
        Self::check_created_by(created_by)?;
        Ok(Self {
            format: Self::FORMAT.to_owned(),
            volume_id: Self::new_volume_id()?,
            created_by: created_by.to_owned(),
        })
    }

    /// The marker at `path`, or `None` when the file does not exist.
    ///
    /// On a file system without hard links, another program may have made the
    /// file and not yet written it. So an empty file gets one second to fill.
    ///
    /// # Errors
    ///
    /// Returns `ENATIVE_METADATA` when the file is not a valid marker of this
    /// layout, and `ENATIVE_IO` when it cannot be read.
    pub fn read(path: &Path) -> Result<Option<Self>, NativeStorageError> {
        Self::wait_for_content(path);
        MarkerFile::read_if_present::<Self>(path)
            .and_then(|found| found.map(Self::validated).transpose())
            .map_err(|error| Self::in_file(path, error))
    }

    /// The random id of the volume. It is information, not a lock.
    #[must_use]
    pub fn volume_id(&self) -> &str {
        &self.volume_id
    }

    /// The BYCKR version that made the tool folder.
    #[must_use]
    pub fn created_by(&self) -> &str {
        &self.created_by
    }

    pub(crate) fn write_if_missing(&self, path: &Path) -> Result<(), NativeStorageError> {
        let bytes = self.to_bytes()?;
        let scratch = crate::write::sibling_scratch(path);
        crate::write::write_new_synced(&scratch, &bytes)?;
        let placed = Self::place(&scratch, path, &bytes);
        let _ = fs::remove_file(&scratch);
        placed?;
        crate::write::sync_parent(path)
    }

    fn place(scratch: &Path, path: &Path, bytes: &[u8]) -> Result<(), NativeStorageError> {
        match fs::hard_link(scratch, path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => Ok(()),
            Err(_) => Self::place_without_link(path, bytes),
        }
    }

    fn place_without_link(path: &Path, bytes: &[u8]) -> Result<(), NativeStorageError> {
        match crate::write::write_new_synced(path, bytes) {
            Err(error) if Self::means_present(&error) => Ok(()),
            result => result,
        }
    }

    fn means_present(error: &NativeStorageError) -> bool {
        error
            .source
            .as_ref()
            .is_some_and(|source| source.kind() == ErrorKind::AlreadyExists)
    }

    fn to_bytes(&self) -> Result<Vec<u8>, NativeStorageError> {
        let mut bytes =
            serde_json::to_vec(self).map_err(|error| Self::corrupt(&error.to_string()))?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    fn wait_for_content(path: &Path) {
        let mut pauses = Self::READ_PAUSES;
        while pauses > 0 && Self::is_empty_file(path) {
            std::thread::sleep(Self::READ_PAUSE);
            pauses -= 1;
        }
    }

    fn is_empty_file(path: &Path) -> bool {
        fs::symlink_metadata(path).is_ok_and(|metadata| metadata.is_file() && metadata.len() == 0)
    }

    fn new_volume_id() -> Result<String, NativeStorageError> {
        let mut bytes = [0_u8; Self::VOLUME_ID_BYTES];
        getrandom::fill(&mut bytes).map_err(|error| {
            NativeStorageError::new(
                NativeStorageErrorCode::Io,
                format!("no random volume id for the tool folder: {error}"),
            )
        })?;
        Ok(crate::hex_bytes(&bytes))
    }

    fn validated(self) -> Result<Self, NativeStorageError> {
        self.check_format()?;
        self.check_volume_id()?;
        Self::check_created_by(&self.created_by)?;
        Ok(self)
    }

    fn check_format(&self) -> Result<(), NativeStorageError> {
        if self.format != Self::FORMAT {
            return Err(Self::corrupt(&format!(
                "names the layout `{}`, not `{}`",
                self.format.escape_debug(),
                Self::FORMAT
            )));
        }
        Ok(())
    }

    fn check_volume_id(&self) -> Result<(), NativeStorageError> {
        let right_length = self.volume_id.len() == Self::VOLUME_ID_LENGTH;
        if !right_length || !self.volume_id.bytes().all(Self::is_id_character) {
            return Err(Self::corrupt(
                "has a volumeId that is not 32 lowercase hex characters",
            ));
        }
        Ok(())
    }

    fn is_id_character(byte: u8) -> bool {
        matches!(byte, b'0'..=b'9' | b'a'..=b'f')
    }

    fn check_created_by(created_by: &str) -> Result<(), NativeStorageError> {
        if !(1..=Self::MAX_CREATED_BY_BYTES).contains(&created_by.len()) {
            return Err(Self::corrupt(
                "has a createdBy that is empty or over 64 bytes",
            ));
        }
        Ok(())
    }

    fn corrupt(reason: &str) -> NativeStorageError {
        NativeStorageError::new(
            NativeStorageErrorCode::CorruptMetadata,
            format!("the marker of the tool folder {reason}"),
        )
    }

    fn in_file(path: &Path, error: NativeStorageError) -> NativeStorageError {
        NativeStorageError {
            message: format!("{}: {}", path.display(), error.message),
            ..error
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::time::Duration;

    use super::ToolMarker;
    use crate::layout::tests::TestDrive;

    const VOLUME_ID: &str = "00112233445566778899aabbccddeeff";

    fn marker(created_by: &str) -> ToolMarker {
        ToolMarker::new(created_by).unwrap()
    }

    fn text(format: &str, volume_id: &str, created_by: &str) -> String {
        format!(r#"{{"format":"{format}","volumeId":"{volume_id}","createdBy":"{created_by}"}}"#)
    }

    #[test]
    fn the_json_follows_the_storage_contract() {
        let written = text("byckr.tool-folder.v1", VOLUME_ID, "26.12.0403");
        let marker: ToolMarker = serde_json::from_str(&written).unwrap();
        let marker = marker.validated().unwrap();
        assert_eq!(marker.volume_id(), VOLUME_ID);
        assert_eq!(marker.created_by(), "26.12.0403");
        assert_eq!(serde_json::to_string(&marker).unwrap(), written);
    }

    #[test]
    fn each_new_marker_has_its_own_volume_id() {
        let first = marker("26.12.0403");
        let second = marker("26.12.0403");
        assert_ne!(first.volume_id(), second.volume_id());
        assert!(first.validated().is_ok());
    }

    #[test]
    fn a_bad_field_is_refused() {
        let long_version = "9".repeat(65);
        let upper_case_id = VOLUME_ID.to_uppercase();
        for bad in [
            text("byckr.tool-folder.v2", VOLUME_ID, "x"),
            text(ToolMarker::FORMAT, "0011", "x"),
            text(ToolMarker::FORMAT, &upper_case_id, "x"),
            text(ToolMarker::FORMAT, VOLUME_ID, ""),
            text(ToolMarker::FORMAT, VOLUME_ID, &long_version),
        ] {
            let marker: ToolMarker = serde_json::from_str(&bad).unwrap();
            let error = marker.validated().unwrap_err();
            assert_eq!(error.code().as_str(), "ENATIVE_METADATA", "{bad}");
        }
    }

    #[test]
    fn an_unknown_field_is_refused() {
        let extra = r#"{"format":"byckr.tool-folder.v1","volumeId":"00112233445566778899aabbccddeeff","createdBy":"x","more":1}"#;
        assert!(serde_json::from_str::<ToolMarker>(extra).is_err());
    }

    #[test]
    fn a_marker_is_never_replaced() {
        let drive = TestDrive::new();
        let path = drive.0.join("format.json");
        let first = marker("first");
        first.write_if_missing(&path).unwrap();
        marker("second").write_if_missing(&path).unwrap();
        assert_eq!(ToolMarker::read(&path).unwrap(), Some(first));
    }

    #[test]
    fn a_marker_is_never_replaced_without_hard_links() {
        let drive = TestDrive::new();
        let path = drive.0.join("format.json");
        let first = marker("first");
        let second = marker("second").to_bytes().unwrap();
        ToolMarker::place_without_link(&path, &first.to_bytes().unwrap()).unwrap();
        ToolMarker::place_without_link(&path, &second).unwrap();
        assert_eq!(ToolMarker::read(&path).unwrap(), Some(first));
    }

    #[test]
    fn a_reader_waits_for_a_marker_that_is_still_empty() {
        let drive = TestDrive::new();
        let path = drive.0.join("format.json");
        let expected = marker("26.12.0403");
        fs::write(&path, b"").unwrap();
        let read = std::thread::scope(|scope| {
            let reader = scope.spawn(|| ToolMarker::read(&path).unwrap());
            std::thread::sleep(Duration::from_millis(100));
            fs::write(&path, expected.to_bytes().unwrap()).unwrap();
            reader.join().unwrap()
        });
        assert_eq!(read, Some(expected));
    }

    #[test]
    fn a_marker_that_stays_empty_is_refused() {
        let drive = TestDrive::new();
        let path = drive.0.join("format.json");
        fs::write(&path, b"").unwrap();
        let error = ToolMarker::read(&path).unwrap_err();
        assert_eq!(error.code().as_str(), "ENATIVE_METADATA");
    }
}
