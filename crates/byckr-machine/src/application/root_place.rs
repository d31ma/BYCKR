use std::path::{Path, PathBuf};

#[cfg(not(target_family = "wasm"))]
use byckr_storage_native::VolumePlace;
use byckr_storage_native::layout::AppName;

/// The one place a person names for the root (ADR 0036 section 7).
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RootPlace {
    /// `--root`, `byckr.root`: the full path of the root.
    Root(PathBuf),
    /// `--volume`, `byckr.volume`: the top folder of a volume.
    Volume(PathBuf),
    /// `--folder`, `byckr.folder`: any folder that holds the tool folder.
    Folder(PathBuf),
}

impl RootPlace {
    const APP_WITHOUT_PLACE: &'static str = "--app needs --volume or --folder (byckr.app needs byckr.volume or byckr.folder); --root already names the folder of the app";
    const PLACE_WITHOUT_APP: &'static str =
        "--volume and --folder need --app <name> (byckr.app), the name of the app on that volume";

    /// The root of `app` at this place.
    ///
    /// # Errors
    /// Fails for a full path with an app, a volume or folder without one, an
    /// app name that breaks the name rule, and a volume that is not a volume
    /// root.
    pub(super) fn root(&self, app: Option<&str>) -> Result<PathBuf, String> {
        match self {
            Self::Root(path) => Self::full_path(path, app),
            Self::Volume(path) => Self::on_volume(path, &Self::app_name(app)?),
            Self::Folder(path) => Self::in_folder(path, &Self::app_name(app)?),
        }
    }

    /// Whether this is the full path of a root.
    pub(super) fn is_full_path(&self) -> bool {
        matches!(self, Self::Root(_))
    }

    /// The refusal of an app that no volume or folder goes with.
    pub(super) fn app_without_place() -> String {
        Self::APP_WITHOUT_PLACE.to_owned()
    }

    fn full_path(path: &Path, app: Option<&str>) -> Result<PathBuf, String> {
        app.map_or_else(
            || Ok(path.to_path_buf()),
            |_| Err(Self::app_without_place()),
        )
    }

    fn app_name(app: Option<&str>) -> Result<AppName, String> {
        let name = app.ok_or(Self::PLACE_WITHOUT_APP)?;
        AppName::parse(name).map_err(|error| error.to_string())
    }

    #[cfg(not(target_family = "wasm"))]
    fn on_volume(volume: &Path, app: &AppName) -> Result<PathBuf, String> {
        VolumePlace::root_on_volume(volume, app).map_err(|error| error.to_string())
    }

    #[cfg(not(target_family = "wasm"))]
    #[allow(clippy::unnecessary_wraps)] // the browser build of this function fails
    fn in_folder(folder: &Path, app: &AppName) -> Result<PathBuf, String> {
        Ok(VolumePlace::root_in_folder(folder, app))
    }

    #[cfg(target_family = "wasm")]
    fn on_volume(_volume: &Path, _app: &AppName) -> Result<PathBuf, String> {
        Err(Self::no_volumes())
    }

    #[cfg(target_family = "wasm")]
    fn in_folder(_folder: &Path, _app: &AppName) -> Result<PathBuf, String> {
        Err(Self::no_volumes())
    }

    #[cfg(target_family = "wasm")]
    fn no_volumes() -> String {
        "a browser has no volumes; byckr.volume and byckr.folder do not work there".to_owned()
    }
}
