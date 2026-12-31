use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use super::disk_reader::DiskReader;
use super::disk_source::DiskSource;
use super::system_disk_refusal::SystemDiskRefusal;
use crate::layout::{AppName, ToolFolder};

/// The rule that a root's parent folder is the tool folder of a volume root
/// (ADR 0036 section 5): `<volume root>/.byckr/<app>`.
pub(crate) struct VolumeRoot;

impl VolumeRoot {
    const VERBATIM_PREFIX: &'static str = r"\\?\";
    const ANY_APP: &'static str = "<app>";

    /// The mount point the root at `path` lives on: its parent's, which the
    /// handshake reports as `storage.volume`. `None` when BYCKR cannot tell.
    pub(crate) fn of(path: &Path) -> Option<PathBuf> {
        DiskReader.mount_point(&Self::parent(path)).ok()
    }

    /// Admit the root at `path` when its parent folder is the tool folder of
    /// a volume root. Links are followed first, and the OS names the volume
    /// root. The volume may be the start disk: `SystemDiskRule` refuses that.
    ///
    /// # Errors
    ///
    /// Returns `NotVolumeRoot`, naming the right path, for a root in any
    /// other place, and `CouldNotTell` when a link cannot be followed or the
    /// mount point cannot be read.
    pub(crate) fn check(disks: &dyn DiskSource, path: &Path) -> Result<PathBuf, SystemDiskRefusal> {
        let root = disks.resolved(path).map_err(Self::could_not_tell)?;
        let mount = disks
            .mount_point(&Self::parent(&root))
            .map_err(Self::could_not_tell)?;
        Self::judge(disks, &root, mount)
    }

    fn judge(
        disks: &dyn DiskSource,
        root: &Path,
        mount: PathBuf,
    ) -> Result<PathBuf, SystemDiskRefusal> {
        if Self::is_in_tool_folder(root, &mount) {
            return Ok(mount);
        }
        Err(Self::misplaced(disks, root))
    }

    /// The refusal names the volume of the root itself: a root that is a
    /// volume root has its parent on another volume.
    fn misplaced(disks: &dyn DiskSource, root: &Path) -> SystemDiskRefusal {
        disks
            .mount_point(root)
            .map_or_else(Self::could_not_tell, |mount| {
                SystemDiskRefusal::NotVolumeRoot {
                    parent: Self::parent(root),
                    right_path: Some(Self::right_path(root, &mount)),
                    mount,
                }
            })
    }

    /// A root that ends in `..` has no name of its own, so it is in no tool
    /// folder.
    fn is_in_tool_folder(root: &Path, mount: &Path) -> bool {
        let tool_folder = ToolFolder::path_in(mount);
        root.file_name().is_some() && Self::key(&Self::parent(root)) == Self::key(&tool_folder)
    }

    /// Where the app of `root` belongs on the volume at `mount`.
    fn right_path(root: &Path, mount: &Path) -> PathBuf {
        let app = AppName::from_root_folder(root)
            .map_or_else(|_| Self::ANY_APP.to_owned(), |name| name.to_string());
        ToolFolder::path_in(mount).join(app)
    }

    fn could_not_tell(reason: String) -> SystemDiskRefusal {
        SystemDiskRefusal::CouldNotTell { reason }
    }

    /// The folder that holds `path`; the top folder `/` holds itself.
    fn parent(path: &Path) -> PathBuf {
        path.parent().unwrap_or(path).to_path_buf()
    }

    /// `path` as its parts, without a Windows `\\?\` prefix or a trailing
    /// separator, so `\\?\D:\` and `D:\` compare equal.
    fn key(path: &Path) -> Vec<String> {
        let text = path.to_string_lossy();
        let plain = text.strip_prefix(Self::VERBATIM_PREFIX).unwrap_or(&text);
        Path::new(plain)
            .components()
            .map(|part| Self::fold(part.as_os_str()))
            .collect()
    }

    /// Windows paths ignore case.
    #[cfg(windows)]
    fn fold(part: &OsStr) -> String {
        part.to_string_lossy().to_lowercase()
    }

    #[cfg(not(windows))]
    fn fold(part: &OsStr) -> String {
        part.to_string_lossy().into_owned()
    }
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    use super::DiskReader;
    use super::VolumeRoot;
    use crate::system_disk::disk_description::DiskDescription;
    use crate::system_disk::disk_source::DiskSource;
    use crate::system_disk::system_disk_refusal::SystemDiskRefusal;
    use std::path::{Path, PathBuf};

    /// Mount points `/`, `/Volumes/Data`, `/Volumes/Other` and `/mnt/share`.
    /// Two links: `/home/me/data` leads to `/Volumes/Data`, and
    /// `/Volumes/Other/.byckr` leads to `/Volumes/Data/elsewhere`.
    struct FakeMounts;

    impl DiskSource for FakeMounts {
        fn system(&self) -> Result<DiskDescription, String> {
            Ok(DiskDescription::named("system"))
        }

        fn describe(&self, _path: &Path) -> Result<DiskDescription, String> {
            Ok(DiskDescription::named("system"))
        }

        fn images(&self, _disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
            Ok(Vec::new())
        }

        fn remote(&self, _path: &Path) -> Result<bool, String> {
            Ok(false)
        }

        fn mount_point(&self, path: &Path) -> Result<PathBuf, String> {
            ["/Volumes/Data", "/Volumes/Other", "/mnt/share", "/"]
                .into_iter()
                .find(|mount| path.starts_with(mount))
                .map(PathBuf::from)
                .ok_or_else(|| "no mount".to_owned())
        }

        fn resolved(&self, path: &Path) -> Result<PathBuf, String> {
            let links = [
                ("/home/me/data", "/Volumes/Data"),
                ("/Volumes/Other/.byckr", "/Volumes/Data/elsewhere"),
            ];
            Ok(links
                .into_iter()
                .find_map(|(link, target)| {
                    Some(Path::new(target).join(path.strip_prefix(link).ok()?))
                })
                .unwrap_or_else(|| path.to_path_buf()))
        }
    }

    struct BrokenMounts;

    impl DiskSource for BrokenMounts {
        fn system(&self) -> Result<DiskDescription, String> {
            Err("unused".to_owned())
        }

        fn describe(&self, _path: &Path) -> Result<DiskDescription, String> {
            Err("unused".to_owned())
        }

        fn images(&self, _disk: &DiskDescription) -> Result<Vec<PathBuf>, String> {
            Err("unused".to_owned())
        }

        fn remote(&self, _path: &Path) -> Result<bool, String> {
            Err("unused".to_owned())
        }

        fn mount_point(&self, _path: &Path) -> Result<PathBuf, String> {
            Err("statfs failed".to_owned())
        }

        fn resolved(&self, path: &Path) -> Result<PathBuf, String> {
            Ok(path.to_path_buf())
        }
    }

    fn admitted(path: &str) -> PathBuf {
        VolumeRoot::check(&FakeMounts, Path::new(path)).unwrap()
    }

    fn refused(path: &str) -> SystemDiskRefusal {
        VolumeRoot::check(&FakeMounts, Path::new(path)).unwrap_err()
    }

    fn right_path(path: &str) -> PathBuf {
        let refusal = refused(path);
        let SystemDiskRefusal::NotVolumeRoot {
            right_path: Some(right_path),
            ..
        } = refusal
        else {
            panic!("{path}: {refusal:?}");
        };
        right_path
    }

    #[test]
    fn a_root_in_the_tool_folder_of_a_volume_root_is_admitted() {
        assert_eq!(
            admitted("/Volumes/Data/.byckr/chat"),
            PathBuf::from("/Volumes/Data")
        );
        assert_eq!(
            admitted("/mnt/share/.byckr/chat"),
            PathBuf::from("/mnt/share")
        );
    }

    #[test]
    fn a_root_one_level_deeper_is_refused_and_names_the_right_path() {
        assert_eq!(
            refused("/Volumes/Data/.byckr/team/chat"),
            SystemDiskRefusal::NotVolumeRoot {
                parent: PathBuf::from("/Volumes/Data/.byckr/team"),
                mount: PathBuf::from("/Volumes/Data"),
                right_path: Some(PathBuf::from("/Volumes/Data/.byckr/chat")),
            }
        );
    }

    #[test]
    fn a_tool_folder_that_is_not_in_the_volume_root_is_refused() {
        assert_eq!(
            right_path("/Volumes/Data/team/.byckr/chat"),
            PathBuf::from("/Volumes/Data/.byckr/chat")
        );
    }

    #[test]
    fn a_root_without_the_tool_folder_is_refused() {
        for path in ["/Volumes/Data/chat", "/Volumes/Data/.hyckr/chat"] {
            assert_eq!(
                right_path(path),
                PathBuf::from("/Volumes/Data/.byckr/chat"),
                "{path}"
            );
        }
    }

    #[test]
    fn a_folder_that_cannot_be_an_app_gets_a_path_with_a_free_name() {
        for path in [
            "/Volumes/Data",
            "/Volumes/Data/.byckr",
            "/Volumes/Data/.byckr/..",
        ] {
            assert_eq!(
                right_path(path),
                PathBuf::from("/Volumes/Data/.byckr/<app>"),
                "{path}"
            );
        }
    }

    #[test]
    fn a_link_to_the_volume_is_followed_first() {
        assert_eq!(
            admitted("/home/me/data/.byckr/chat"),
            PathBuf::from("/Volumes/Data")
        );
    }

    #[test]
    fn a_tool_folder_that_is_a_link_to_another_place_is_refused() {
        assert_eq!(
            refused("/Volumes/Other/.byckr/chat"),
            SystemDiskRefusal::NotVolumeRoot {
                parent: PathBuf::from("/Volumes/Data/elsewhere"),
                mount: PathBuf::from("/Volumes/Data"),
                right_path: Some(PathBuf::from("/Volumes/Data/.byckr/chat")),
            }
        );
    }

    #[cfg(unix)]
    #[test]
    fn the_operating_system_names_the_volume_root_behind_a_real_link() {
        let scratch = crate::system_disk::scratch::Scratch::new("volume-root-link");
        let link = scratch.path().join("link");
        std::os::unix::fs::symlink("/", &link).unwrap();
        let mount = VolumeRoot::check(&DiskReader, &link.join(".byckr/chat")).unwrap();
        assert_eq!(mount, PathBuf::from("/"));
    }

    #[test]
    fn a_mount_point_that_cannot_be_read_cannot_be_told() {
        let refusal = VolumeRoot::check(&BrokenMounts, Path::new("/Volumes/Data/x")).unwrap_err();
        assert_eq!(
            refusal,
            SystemDiskRefusal::CouldNotTell {
                reason: "statfs failed".to_owned()
            }
        );
    }

    #[test]
    fn a_verbatim_prefix_and_a_trailing_separator_do_not_matter() {
        assert_eq!(
            VolumeRoot::key(Path::new(r"\\?\/mnt/share/")),
            VolumeRoot::key(Path::new("/mnt/share"))
        );
    }

    /// macOS firmlinks: the temp folder `/private/var/...` is on the mount
    /// `/System/Volumes/Data`, which is not a prefix of its path.
    #[test]
    fn the_volume_of_a_missing_root_in_the_temp_folder_is_read() {
        let temp = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        let root = temp.join("byckr-volume-root-test").join("root");
        let volume = VolumeRoot::of(&root).unwrap();
        assert!(volume.is_absolute(), "{}", volume.display());
        assert_ne!(volume, temp.join("byckr-volume-root-test"));
    }
}
