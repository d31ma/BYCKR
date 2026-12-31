use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use super::app_folders::{AppFolderInputs, AppPlatform};
use super::disk_description::DiskDescription;
use super::disk_source::DiskSource;

/// The real answers to [`DiskSource`] on the OS BYCKR runs on (ADR 0032
/// section 2): macOS through `statfs` and `hdiutil`, Linux through
/// `/proc/self/mountinfo` and `/sys`, Windows through its volume calls.
/// Other operating systems cannot tell, so a root there needs the opt-out.
pub(crate) struct DiskReader;

impl DiskReader {
    /// iOS and Android have no other disk: the rule runs in app mode there.
    pub(crate) const MOBILE: bool = cfg!(any(target_os = "ios", target_os = "android"));

    /// The OS whose app-folder rules apply.
    pub(crate) const fn platform() -> AppPlatform {
        if cfg!(target_os = "ios") {
            AppPlatform::Ios
        } else if cfg!(target_os = "android") {
            AppPlatform::Android
        } else if cfg!(target_vendor = "apple") {
            AppPlatform::MacOs
        } else if cfg!(windows) {
            AppPlatform::Windows
        } else {
            AppPlatform::Linux
        }
    }

    /// The OS values app folders are built from.
    pub(crate) fn app_folder_inputs() -> AppFolderInputs {
        let (local_app_data, roaming_app_data) = Self::windows_app_data();
        AppFolderInputs {
            home: std::env::home_dir(),
            xdg_data_home: std::env::var_os("XDG_DATA_HOME").map(PathBuf::from),
            local_app_data,
            roaming_app_data,
        }
    }

    /// Whether this process's user owns `path`'s nearest existing folder.
    #[cfg(unix)]
    pub(crate) fn owned_by_process(path: &Path) -> bool {
        use std::os::unix::fs::MetadataExt;
        let owner = path
            .ancestors()
            .find_map(|ancestor| std::fs::metadata(ancestor).ok())
            .map(|metadata| metadata.uid());
        owner == Some(rustix::process::geteuid().as_raw())
    }

    #[cfg(not(unix))]
    pub(crate) fn owned_by_process(_path: &Path) -> bool {
        false
    }

    #[cfg(windows)]
    fn windows_app_data() -> (Option<PathBuf>, Option<PathBuf>) {
        super::windows_disks::WindowsDisks::app_data_folders()
    }

    #[cfg(not(windows))]
    fn windows_app_data() -> (Option<PathBuf>, Option<PathBuf>) {
        (None, None)
    }

    /// The canonical nearest existing folder of `path`: the place a missing
    /// root would be created.
    fn existing(path: &Path) -> Result<PathBuf, String> {
        let absolute = std::path::absolute(path).map_err(|error| error.to_string())?;
        let existing = absolute
            .ancestors()
            .find(|ancestor| ancestor.exists())
            .ok_or_else(|| format!("no part of {} exists", path.display()))?;
        std::fs::canonicalize(existing).map_err(|error| error.to_string())
    }

    /// The nearest part of `path` that is there. A link counts even when the
    /// folder it leads to is missing.
    fn nearest_entry(path: &Path) -> Result<&Path, String> {
        path.ancestors()
            .find(|ancestor| std::fs::symlink_metadata(ancestor).is_ok())
            .ok_or_else(|| format!("no part of {} exists", path.display()))
    }

    fn followed(path: &Path) -> Result<PathBuf, String> {
        std::fs::canonicalize(path)
            .map_err(|error| format!("{} cannot be followed ({error})", path.display()))
    }

    #[cfg(target_os = "macos")]
    fn describe_existing(path: &Path) -> Result<DiskDescription, String> {
        super::apple_disks::AppleDisks::describe(path)
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn describe_existing(path: &Path) -> Result<DiskDescription, String> {
        let table = std::fs::read_to_string("/proc/self/mountinfo")
            .map_err(|error| format!("/proc/self/mountinfo cannot be read ({error})"))?;
        super::linux_disks::LinuxDisks::new(&table, Path::new("/sys")).describe(path)
    }

    #[cfg(windows)]
    fn describe_existing(path: &Path) -> Result<DiskDescription, String> {
        super::windows_disks::WindowsDisks::describe(path)
    }

    #[cfg(not(any(
        target_os = "macos",
        target_os = "linux",
        target_os = "android",
        windows
    )))]
    fn describe_existing(_path: &Path) -> Result<DiskDescription, String> {
        Err("BYCKR cannot tell disks apart on this operating system".to_owned())
    }

    #[cfg(target_os = "macos")]
    fn mount_point_of(path: &Path) -> Result<PathBuf, String> {
        super::apple_disks::AppleDisks::mount_point(path)
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn mount_point_of(path: &Path) -> Result<PathBuf, String> {
        let table = std::fs::read_to_string("/proc/self/mountinfo")
            .map_err(|error| format!("/proc/self/mountinfo cannot be read ({error})"))?;
        let table = super::mount_table::MountTable::parse(&table);
        table.holding(path).map(|mount| mount.location.clone())
    }

    #[cfg(windows)]
    fn mount_point_of(path: &Path) -> Result<PathBuf, String> {
        super::windows_disks::WindowsDisks::mount_point(path)
    }

    #[cfg(not(any(
        target_os = "macos",
        target_os = "linux",
        target_os = "android",
        windows
    )))]
    fn mount_point_of(_path: &Path) -> Result<PathBuf, String> {
        Err("BYCKR cannot read mount points on this operating system".to_owned())
    }

    #[cfg(windows)]
    fn system_disk() -> Result<DiskDescription, String> {
        super::windows_disks::WindowsDisks::system()
    }

    #[cfg(not(windows))]
    fn system_disk() -> Result<DiskDescription, String> {
        Self::describe_existing(Path::new("/"))
    }

    #[cfg(target_os = "macos")]
    fn images_of(disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
        super::apple_disks::AppleDisks::images(disk)
    }

    #[cfg(windows)]
    fn images_of(disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
        super::windows_disks::WindowsDisks::images(disk)
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    #[expect(
        clippy::unnecessary_wraps,
        reason = "the macOS and Windows forms can fail, and all forms share one signature"
    )]
    fn images_of(disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
        Ok(disk.images.clone())
    }
}

impl DiskSource for DiskReader {
    /// Read once per process: the system disk does not move.
    fn system(&self) -> Result<DiskDescription, String> {
        static SYSTEM: OnceLock<Result<DiskDescription, String>> = OnceLock::new();
        SYSTEM.get_or_init(Self::system_disk).clone()
    }

    fn describe(&self, path: &Path) -> Result<DiskDescription, String> {
        Self::describe_existing(&Self::existing(path)?)
    }

    fn images(&self, disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
        Self::images_of(disk)
    }

    fn remote(&self, path: &Path) -> Result<bool, String> {
        crate::FilesystemInfo::of_path(path)
            .map(|filesystem| filesystem.remote)
            .map_err(|error| {
                format!(
                    "the filesystem of {} cannot be read ({error})",
                    path.display()
                )
            })
    }

    fn mount_point(&self, path: &Path) -> Result<PathBuf, String> {
        Self::mount_point_of(&Self::existing(path)?)
    }

    fn resolved(&self, path: &Path) -> Result<PathBuf, String> {
        let absolute = std::path::absolute(path).map_err(|error| error.to_string())?;
        let found = Self::nearest_entry(&absolute)?;
        let missing = absolute
            .strip_prefix(found)
            .map_err(|error| error.to_string())?;
        let real = Self::followed(found)?;
        Ok(real.components().chain(missing.components()).collect())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::{DiskReader, DiskSource};
    use crate::system_disk::scratch::Scratch;
    use std::os::unix::fs::symlink;
    use std::path::PathBuf;

    fn real_folder(scratch: &Scratch) -> PathBuf {
        let folder = std::fs::canonicalize(scratch.path()).unwrap().join("real");
        std::fs::create_dir(&folder).unwrap();
        folder
    }

    #[test]
    fn a_link_is_followed_and_the_missing_parts_stay() {
        let scratch = Scratch::new("resolved-link");
        let real = real_folder(&scratch);
        let link = scratch.path().join("link");
        symlink(&real, &link).unwrap();
        assert_eq!(
            DiskReader.resolved(&link.join(".byckr/chat")).unwrap(),
            real.join(".byckr/chat")
        );
    }

    #[test]
    fn an_existing_folder_is_its_own_place() {
        let scratch = Scratch::new("resolved-folder");
        let real = real_folder(&scratch);
        assert_eq!(DiskReader.resolved(&real).unwrap(), real);
    }

    #[test]
    fn a_link_to_a_missing_folder_is_not_taken_for_a_missing_folder() {
        let scratch = Scratch::new("resolved-dangling");
        let real = real_folder(&scratch);
        let link = real.join(".byckr");
        symlink(real.join("missing"), &link).unwrap();
        let reason = DiskReader.resolved(&link.join("chat")).unwrap_err();
        assert!(reason.contains(&link.display().to_string()), "{reason}");
    }
}
