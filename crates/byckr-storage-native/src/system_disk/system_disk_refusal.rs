use std::path::{Path, PathBuf};

use crate::{NativeStorageError, NativeStorageErrorCode};

/// Why a root is refused with `ESYSTEMDISK` (ADR 0032 section 4), or with
/// `ENOTVOLUMEROOT` when it is not in the tool folder of a volume root (ADR
/// 0036 section 5).
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum SystemDiskRefusal {
    /// The root's parent is not the tool folder of a volume root.
    /// `right_path` is empty when BYCKR cannot use the volume at `mount`.
    NotVolumeRoot {
        parent: PathBuf,
        mount: PathBuf,
        right_path: Option<PathBuf>,
    },
    /// The root is on the system disk.
    SystemDisk { disk: String },
    /// The root is on a memory filesystem (Linux `tmpfs`, `ramfs`).
    Memory { disk: String },
    /// The root is on a disk image whose file is on the system disk.
    ImageOnSystemDisk { disk: String, image: PathBuf },
    /// BYCKR cannot tell which disk holds the root.
    CouldNotTell { reason: String },
    /// App mode: the root is outside the app's folders and refused for
    /// another reason too.
    OutsideApp {
        app: String,
        folders: String,
        inner: Box<Self>,
    },
    /// A setting is invalid, such as an app id that escapes its folder.
    Setting { reason: String },
}

impl SystemDiskRefusal {
    const ADVICE: &'static str = "A BYCKR server keeps its data on another local disk: a disk under \
         /Volumes on macOS, a mounted disk such as /mnt/<disk> on Linux, or a drive other than \
         the Windows drive on Windows. To use the system disk anyway (tests, CI, a laptop), pass \
         --allow-system-disk or set byckr.allowSystemDisk to true. \
         An app that keeps its data in its own data folder passes --app-id <id> or sets \
         byckr.appId.";
    const OTHER_VOLUME: &'static str = "BYCKR cannot use this volume. Choose another volume.";

    /// The `ESYSTEMDISK` or `ENOTVOLUMEROOT` error for the root at `path`.
    pub(crate) fn error(&self, path: &Path) -> NativeStorageError {
        NativeStorageError::new(
            self.code(),
            format!(
                "BYCKR root {} {} {}",
                path.display(),
                self.reason(),
                Self::ADVICE
            ),
        )
    }

    fn code(&self) -> NativeStorageErrorCode {
        match self {
            Self::NotVolumeRoot { .. } => NativeStorageErrorCode::NotVolumeRoot,
            Self::OutsideApp { inner, .. } => inner.code(),
            _ => NativeStorageErrorCode::SystemDisk,
        }
    }

    /// Whether the root is on the system disk, for the handshake; `None`
    /// when BYCKR did not look or could not tell.
    pub(crate) fn system_disk(&self) -> Option<bool> {
        match self {
            Self::SystemDisk { .. } => Some(true),
            Self::Memory { .. } | Self::ImageOnSystemDisk { .. } => Some(false),
            Self::NotVolumeRoot { .. } | Self::CouldNotTell { .. } | Self::Setting { .. } => None,
            Self::OutsideApp { inner, .. } => inner.system_disk(),
        }
    }

    fn reason(&self) -> String {
        match self {
            Self::NotVolumeRoot {
                parent,
                mount,
                right_path,
            } => format!(
                "is not in the right place on its volume: its parent folder is {}, and the \
                 volume root is {}. {}",
                parent.display(),
                mount.display(),
                Self::right_place(right_path.as_deref())
            ),
            Self::SystemDisk { disk } => format!("is on the system disk ({disk})."),
            Self::Memory { disk } => format!("is on a memory file system ({disk})."),
            Self::ImageOnSystemDisk { disk, image } => format!(
                "is on a disk image ({disk}) whose file {} is on the system disk.",
                image.display()
            ),
            Self::CouldNotTell { reason } => {
                format!("is refused because BYCKR could not tell which disk holds it ({reason}).")
            }
            Self::OutsideApp {
                app,
                folders,
                inner,
            } => format!(
                "is outside the folder of app {app} ({folders}), and {}",
                inner.reason().trim_start_matches("is ")
            ),
            Self::Setting { reason } => format!("cannot be checked: {reason}."),
        }
    }

    fn right_place(right_path: Option<&Path>) -> String {
        right_path.map_or_else(
            || Self::OTHER_VOLUME.to_owned(),
            |path| format!("The right path is {}.", path.display()),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::SystemDiskRefusal;
    use crate::NativeStorageErrorCode;
    use std::path::{Path, PathBuf};

    fn message(refusal: &SystemDiskRefusal) -> String {
        let error = refusal.error(Path::new("/home/me/root"));
        assert_eq!(error.code(), NativeStorageErrorCode::SystemDisk);
        assert_eq!(error.code().as_str(), "ESYSTEMDISK");
        error.to_string()
    }

    fn names_the_opt_out(message: &str) {
        assert!(message.contains("--allow-system-disk"), "{message}");
        assert!(!message.contains("YCKR_ALLOW_SYSTEM_DISK"), "{message}");
        assert!(message.contains("byckr.allowSystemDisk"), "{message}");
        assert!(message.contains("--app-id <id>"), "{message}");
    }

    #[test]
    fn the_system_disk_message_names_the_root_the_disk_and_the_opt_out() {
        let text = message(&SystemDiskRefusal::SystemDisk {
            disk: "disk3".to_owned(),
        });
        assert!(text.contains("BYCKR root /home/me/root is on the system disk (disk3)."));
        names_the_opt_out(&text);
    }

    #[test]
    fn every_variant_names_the_opt_out() {
        let image = SystemDiskRefusal::ImageOnSystemDisk {
            disk: "disk9".to_owned(),
            image: PathBuf::from("/home/me/data.dmg"),
        };
        let unknown = SystemDiskRefusal::CouldNotTell {
            reason: "hdiutil timed out after 15 s".to_owned(),
        };
        let memory = SystemDiskRefusal::Memory {
            disk: "0:28 tmpfs on /tmp".to_owned(),
        };
        let app = SystemDiskRefusal::OutsideApp {
            app: "com.example.app".to_owned(),
            folders: "/home/me/.local/share/com.example.app".to_owned(),
            inner: Box::new(SystemDiskRefusal::SystemDisk {
                disk: "dev:8:2".to_owned(),
            }),
        };
        for refusal in [image, unknown, memory, app] {
            names_the_opt_out(&message(&refusal));
        }
    }

    fn misplaced(right_path: Option<&str>) -> SystemDiskRefusal {
        SystemDiskRefusal::NotVolumeRoot {
            parent: PathBuf::from("/Volumes/TestDisk/.byckr/team"),
            mount: PathBuf::from("/Volumes/TestDisk"),
            right_path: right_path.map(PathBuf::from),
        }
    }

    #[test]
    fn a_misplaced_root_is_refused_with_its_own_code_and_the_right_path() {
        let refusal = misplaced(Some("/Volumes/TestDisk/.byckr/app"));
        let error = refusal.error(Path::new("/Volumes/TestDisk/.byckr/team/app"));
        assert_eq!(error.code(), NativeStorageErrorCode::NotVolumeRoot);
        assert_eq!(error.code().as_str(), "ENOTVOLUMEROOT");
        let text = error.to_string();
        assert!(
            text.contains("its parent folder is /Volumes/TestDisk/.byckr/team"),
            "{text}"
        );
        assert!(
            text.contains("the volume root is /Volumes/TestDisk."),
            "{text}"
        );
        assert!(
            text.contains("The right path is /Volumes/TestDisk/.byckr/app."),
            "{text}"
        );
        names_the_opt_out(&text);
        assert_eq!(refusal.system_disk(), None);
    }

    #[test]
    fn a_misplaced_root_on_a_volume_byckr_cannot_use_gets_no_path() {
        let text = misplaced(None)
            .error(Path::new("/Volumes/TestDisk/.byckr/team/app"))
            .to_string();
        assert!(!text.contains("The right path is"), "{text}");
        assert!(text.contains("Choose another volume."), "{text}");
        names_the_opt_out(&text);
    }

    #[test]
    fn app_mode_keeps_the_code_of_the_inner_refusal() {
        let refusal = SystemDiskRefusal::OutsideApp {
            app: "com.example.app".to_owned(),
            folders: "/x/com.example.app".to_owned(),
            inner: Box::new(misplaced(Some("/Volumes/TestDisk/.byckr/app"))),
        };
        let error = refusal.error(Path::new("/Volumes/TestDisk/.byckr/team/app"));
        assert_eq!(error.code(), NativeStorageErrorCode::NotVolumeRoot);
        let text = error.to_string();
        assert!(
            text.contains("and not in the right place on its volume"),
            "{text}"
        );
    }

    #[test]
    fn the_variants_say_why() {
        let image = message(&SystemDiskRefusal::ImageOnSystemDisk {
            disk: "disk9".to_owned(),
            image: PathBuf::from("/home/me/data.dmg"),
        });
        assert!(
            image.contains("disk image (disk9) whose file /home/me/data.dmg is on the system disk")
        );
        let unknown = message(&SystemDiskRefusal::CouldNotTell {
            reason: "hdiutil timed out after 15 s".to_owned(),
        });
        assert!(
            unknown.contains("could not tell which disk holds it (hdiutil timed out after 15 s)")
        );
        let app = message(&SystemDiskRefusal::OutsideApp {
            app: "com.example.app".to_owned(),
            folders: "/x/com.example.app".to_owned(),
            inner: Box::new(SystemDiskRefusal::SystemDisk {
                disk: "disk3".to_owned(),
            }),
        });
        assert!(app.contains("is outside the folder of app com.example.app (/x/com.example.app), and on the system disk (disk3)."), "{app}");
    }
}
