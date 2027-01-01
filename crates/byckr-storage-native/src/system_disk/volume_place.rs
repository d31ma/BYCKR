use std::path::{Path, PathBuf};

use super::system_disk_rule::SystemDiskRule;
use crate::layout::{AppName, ToolFolder};
use crate::{NativeStorageError, NativeStorageErrorCode};

/// The root of an app in the tool folder of a place that a person names
/// (ADR 0036 section 7): `<place>/.byckr/<app>`. This only works out the
/// path. It makes no folder, and the system-disk rule still judges the root
/// when it opens.
pub struct VolumePlace;

impl VolumePlace {
    /// The root of `app` on the volume whose root folder is `volume`.
    ///
    /// # Errors
    ///
    /// Returns `ENOTVOLUMEROOT` when `volume` is not a folder, for example
    /// because its disk is not mounted, or when it is not the root of a
    /// volume. The message then names the right path. Returns `ESYSTEMDISK`
    /// when the OS cannot tell which volume it is.
    pub fn root_on_volume(volume: &Path, app: &AppName) -> Result<PathBuf, NativeStorageError> {
        Self::require_folder(volume)?;
        let root = Self::root_in_folder(volume, app);
        SystemDiskRule::require_volume_root(&root)?;
        Ok(root)
    }

    /// The root of `app` in any folder a person chose with `--folder`. The
    /// folder does not need to be a volume root.
    #[must_use]
    pub fn root_in_folder(folder: &Path, app: &AppName) -> PathBuf {
        ToolFolder::path_in(folder).join(app.as_str())
    }

    fn require_folder(volume: &Path) -> Result<(), NativeStorageError> {
        if !volume.is_dir() {
            return Err(NativeStorageError::new(
                NativeStorageErrorCode::NotVolumeRoot,
                format!(
                    "the volume {} is not a folder that BYCKR can open. Check that its disk is \
                     mounted.",
                    volume.display()
                ),
            ));
        }
        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::VolumePlace;
    use crate::NativeStorageErrorCode;
    use crate::layout::AppName;
    use crate::system_disk::scratch::Scratch;
    use std::path::{Path, PathBuf};

    fn chat() -> AppName {
        AppName::parse("chat").unwrap()
    }

    #[test]
    fn a_volume_root_gives_the_app_folder_in_its_tool_folder() {
        let root = VolumePlace::root_on_volume(Path::new("/"), &chat()).unwrap();
        assert_eq!(root, PathBuf::from("/.byckr/chat"));
    }

    #[test]
    fn a_sub_folder_is_not_a_volume() {
        let scratch = Scratch::new("volume-place");
        let error = VolumePlace::root_on_volume(scratch.path(), &chat()).unwrap_err();
        assert_eq!(error.code(), NativeStorageErrorCode::NotVolumeRoot);
        assert!(
            error.message().contains("the volume root is"),
            "{}",
            error.message()
        );
    }

    #[test]
    fn a_volume_that_is_not_mounted_is_refused() {
        let scratch = Scratch::new("volume-place-missing");
        let missing = scratch.path().join("missing");
        let error = VolumePlace::root_on_volume(&missing, &chat()).unwrap_err();
        assert_eq!(error.code(), NativeStorageErrorCode::NotVolumeRoot);
        assert!(error.message().contains("mounted"), "{}", error.message());
    }

    #[test]
    fn a_folder_gives_the_app_folder_in_its_tool_folder() {
        let root = VolumePlace::root_in_folder(Path::new("/mnt/share/team"), &chat());
        assert_eq!(root, PathBuf::from("/mnt/share/team/.byckr/chat"));
    }
}
