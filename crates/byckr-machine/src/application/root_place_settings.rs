use std::path::PathBuf;

use super::root_place::RootPlace;
use crate::NamespaceSeparation;

/// Where the root is, as one source names it: the command line, or the
/// `byckr` section of `application.json` (ADR 0036 section 7). At most one of
/// root, volume and folder, and the app that goes with a volume or folder.
///
/// Volume, folder and app are refused until slice L1-5 switches the new
/// layout on. They are never ignored, because the data would then go to a
/// place the person did not name.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct RootPlaceSettings {
    place: Option<RootPlace>,
    app: Option<String>,
}

impl RootPlaceSettings {
    const UNSUPPORTED: &'static str = "--volume, --folder and --app (byckr.volume, byckr.folder and byckr.app) are not supported in this build yet; name the root with --root or byckr.root";
    const MORE_THAN_ONE_PLACE: &'static str = "only one of --root, --volume and --folder (byckr.root, byckr.volume and byckr.folder) may be given";

    /// The place one source names.
    ///
    /// # Errors
    /// Fails for a volume, folder or app while the new layout is switched
    /// off, and for more than one of root, volume and folder.
    pub fn new(
        root: Option<PathBuf>,
        volume: Option<PathBuf>,
        folder: Option<PathBuf>,
        app: Option<String>,
    ) -> Result<Self, String> {
        let uses_new_layout = [volume.is_some(), folder.is_some(), app.is_some()].contains(&true);
        Self::require_supported(uses_new_layout)?;
        let place = Self::only_place([
            root.map(RootPlace::Root),
            volume.map(RootPlace::Volume),
            folder.map(RootPlace::Folder),
        ])?;
        Ok(Self { place, app })
    }

    /// This source over `base`: a place here replaces the place there, and an
    /// app here replaces the app there. A full path here leaves nothing of
    /// `base`, because it already names the folder of the app.
    pub(super) fn over(self, base: Self) -> Self {
        if self.names_full_path() {
            return self;
        }
        Self {
            place: self.place.or(base.place),
            app: self.app.or(base.app),
        }
    }

    /// The path of the root; none when no place is named.
    ///
    /// # Errors
    /// Fails for an app without a volume or folder, and as
    /// [`RootPlace::root`] does.
    pub(super) fn root(&self) -> Result<Option<PathBuf>, String> {
        match &self.place {
            Some(place) => place.root(self.app.as_deref()).map(Some),
            None => self.no_root(),
        }
    }

    fn names_full_path(&self) -> bool {
        self.place.as_ref().is_some_and(RootPlace::is_full_path)
    }

    fn no_root(&self) -> Result<Option<PathBuf>, String> {
        self.app
            .as_ref()
            .map_or(Ok(None), |_| Err(RootPlace::app_without_place()))
    }

    fn require_supported(uses_new_layout: bool) -> Result<(), String> {
        if uses_new_layout && !NamespaceSeparation::enabled() {
            return Err(Self::UNSUPPORTED.to_owned());
        }
        Ok(())
    }

    fn only_place(places: [Option<RootPlace>; 3]) -> Result<Option<RootPlace>, String> {
        let mut named = places.into_iter().flatten();
        let first = named.next();
        if named.next().is_some() {
            return Err(Self::MORE_THAN_ONE_PLACE.to_owned());
        }
        Ok(first)
    }
}
