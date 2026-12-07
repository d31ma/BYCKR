use std::sync::{Mutex, OnceLock, PoisonError};

use super::app_id::AppId;
use super::opt_out_source::OptOutSource;
use super::placement_settings::PlacementSettings;
use super::test_profile_switch::TestProfileSwitch;

/// Where a root may live in this process (ADR 0032 section 3).
///
/// The CLI resolves it once from its flags and its configuration file, and
/// installs it. A library host that installs nothing gets a data disk. No
/// environment variable changes it. Only a test build (the `test-support`
/// feature) also reads `byckr.allowSystemDisk` from the repository's
/// `application.test.json` when nothing is installed. The app id comes only
/// from a flag or `byckr.appId`.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum RootPlacement {
    /// The default: a local disk that is not the system disk.
    DataDisk,
    /// The opt-out: any local disk, the system disk included.
    AllowSystemDisk(OptOutSource),
    /// App mode: also the app's own data folder.
    AppOwned(AppId),
}

impl RootPlacement {
    /// Resolve `settings`.
    ///
    /// The opt-out is on when the flag or the configuration key turns it
    /// on. The app id comes from the flag, else the configuration key. The
    /// opt-out wins over app mode.
    ///
    /// # Errors
    ///
    /// Returns a message for an invalid app id.
    pub fn resolve(settings: &PlacementSettings) -> Result<Self, String> {
        let source = Self::opt_out_source(settings);
        let app_id = Self::app_id(settings)?;
        Ok(Self::choose(source, app_id))
    }

    /// Make this the placement of every root this process opens.
    pub fn install(self) {
        *Self::slot().lock().unwrap_or_else(PoisonError::into_inner) = Some(self);
    }

    /// The installed placement, or the placement of a process that
    /// installed none.
    ///
    /// # Errors
    ///
    /// None today; the signature keeps room for a setting that can fail.
    pub fn current() -> Result<Self, String> {
        let installed = Self::slot()
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        Ok(installed.unwrap_or_else(Self::uninstalled))
    }

    /// A process that installed nothing: a data disk, or in a test build the
    /// test profile's opt-out.
    #[must_use]
    pub fn uninstalled() -> Self {
        let source = TestProfileSwitch::allows_system_disk().then_some(OptOutSource::TestProfile);
        Self::choose(source, None)
    }

    fn slot() -> &'static Mutex<Option<Self>> {
        static SLOT: OnceLock<Mutex<Option<RootPlacement>>> = OnceLock::new();
        SLOT.get_or_init(|| Mutex::new(None))
    }

    fn opt_out_source(settings: &PlacementSettings) -> Option<OptOutSource> {
        [
            (settings.allow_flag, OptOutSource::Flag),
            (settings.allow_config, OptOutSource::Config),
        ]
        .into_iter()
        .find_map(|(on, source)| on.then_some(source))
    }

    fn app_id(settings: &PlacementSettings) -> Result<Option<AppId>, String> {
        let text = settings
            .app_id_flag
            .clone()
            .or_else(|| settings.app_id_config.clone());
        text.map(|text| AppId::parse(&text)).transpose()
    }

    fn choose(source: Option<OptOutSource>, app_id: Option<AppId>) -> Self {
        if let Some(source) = source {
            return Self::AllowSystemDisk(source);
        }
        app_id.map_or(Self::DataDisk, Self::AppOwned)
    }
}

#[cfg(test)]
mod tests {
    use super::{AppId, OptOutSource, PlacementSettings, RootPlacement};

    fn resolve(settings: &PlacementSettings) -> RootPlacement {
        RootPlacement::resolve(settings).unwrap()
    }

    #[test]
    fn nothing_set_means_a_data_disk() {
        assert_eq!(
            resolve(&PlacementSettings::default()),
            RootPlacement::DataDisk
        );
    }

    #[test]
    fn each_form_of_the_opt_out_turns_it_on() {
        let flag = PlacementSettings {
            allow_flag: true,
            ..PlacementSettings::default()
        };
        let config = PlacementSettings {
            allow_config: true,
            ..PlacementSettings::default()
        };
        assert_eq!(
            resolve(&flag),
            RootPlacement::AllowSystemDisk(OptOutSource::Flag)
        );
        assert_eq!(
            resolve(&config),
            RootPlacement::AllowSystemDisk(OptOutSource::Config)
        );
    }

    #[test]
    fn the_flag_is_named_before_the_config() {
        let all = PlacementSettings {
            allow_flag: true,
            allow_config: true,
            ..PlacementSettings::default()
        };
        assert_eq!(
            resolve(&all),
            RootPlacement::AllowSystemDisk(OptOutSource::Flag)
        );
    }

    #[test]
    fn a_test_build_reads_the_opt_out_from_the_test_profile() {
        assert_eq!(
            RootPlacement::uninstalled(),
            RootPlacement::AllowSystemDisk(OptOutSource::TestProfile)
        );
    }

    #[test]
    fn the_app_id_flag_wins_over_the_config() {
        let settings = PlacementSettings {
            app_id_flag: Some("com.example.flag".to_owned()),
            app_id_config: Some("com.example.config".to_owned()),
            ..PlacementSettings::default()
        };
        assert_eq!(
            resolve(&settings),
            RootPlacement::AppOwned(AppId::parse("com.example.flag").unwrap())
        );
        let config = PlacementSettings {
            app_id_config: Some("com.example.config".to_owned()),
            ..PlacementSettings::default()
        };
        assert_eq!(
            resolve(&config),
            RootPlacement::AppOwned(AppId::parse("com.example.config").unwrap())
        );
    }

    #[test]
    fn the_opt_out_wins_over_app_mode() {
        let settings = PlacementSettings {
            allow_flag: true,
            app_id_flag: Some("com.example.app".to_owned()),
            ..PlacementSettings::default()
        };
        assert_eq!(
            resolve(&settings),
            RootPlacement::AllowSystemDisk(OptOutSource::Flag)
        );
    }

    #[test]
    fn an_invalid_app_id_is_an_error() {
        let settings = PlacementSettings {
            app_id_config: Some("../escape".to_owned()),
            ..PlacementSettings::default()
        };
        let error = RootPlacement::resolve(&settings).unwrap_err();
        assert!(error.contains("app id"));
    }
}
