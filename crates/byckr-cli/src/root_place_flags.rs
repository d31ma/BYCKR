use std::path::{Path, PathBuf};

use byckr_machine::{ApplicationConfig, RootPlaceSettings};

/// Turns `--volume`, `--folder` and `--app` into the `--root` they name
/// (ADR 0036 section 7), before any command reads its arguments. So every
/// command that takes `--root` takes them too.
pub struct RootPlaceFlags;

impl RootPlaceFlags {
    const CONFIG: &'static str = "--config";
    const ROOT: &'static str = "--root";
    const VOLUME: &'static str = "--volume";
    const FOLDER: &'static str = "--folder";
    const APP: &'static str = "--app";
    const REPLACED: [&'static str; 4] = [Self::ROOT, Self::VOLUME, Self::FOLDER, Self::APP];

    /// `arguments` with one `--root` in place of the place flags. Arguments
    /// without `--volume`, `--folder` and `--app` stay as they are.
    ///
    /// # Errors
    /// Fails when the flags and the configuration name no single root, and
    /// for every use of the three flags while the new layout is switched off.
    pub fn expand(arguments: Vec<String>) -> Result<Vec<String>, String> {
        let names_place = Self::names_place(&arguments);
        Self::replace_places(arguments, names_place)
    }

    /// The place `--root` alone names, for a command whose arguments went
    /// through [`Self::expand`].
    ///
    /// # Errors
    /// Fails as [`RootPlaceSettings::new`] does.
    pub fn settings(arguments: &[String]) -> Result<RootPlaceSettings, String> {
        RootPlaceSettings::new(
            Self::path(arguments, Self::ROOT),
            Self::path(arguments, Self::VOLUME),
            Self::path(arguments, Self::FOLDER),
            super::option(arguments, Self::APP).map(str::to_owned),
        )
    }

    fn names_place(arguments: &[String]) -> bool {
        arguments
            .iter()
            .any(|argument| [Self::VOLUME, Self::FOLDER, Self::APP].contains(&argument.as_str()))
    }

    fn replace_places(arguments: Vec<String>, names_place: bool) -> Result<Vec<String>, String> {
        if names_place {
            return Self::with_root(&arguments);
        }
        Ok(arguments)
    }

    fn with_root(arguments: &[String]) -> Result<Vec<String>, String> {
        let flags = Self::settings(arguments)?;
        let config = super::option(arguments, Self::CONFIG).map(Path::new);
        let root = ApplicationConfig::root_at(config, flags)?
            .ok_or("--volume, --folder and --app name no root")?;
        let mut expanded = Self::without_places(arguments);
        expanded.extend([Self::ROOT.to_owned(), Self::text(root)?]);
        Ok(expanded)
    }

    fn without_places(arguments: &[String]) -> Vec<String> {
        (0..arguments.len())
            .filter(|index| !Self::is_place_part(arguments, *index))
            .map(|index| arguments[index].clone())
            .collect()
    }

    /// Whether the argument at `index` is a place flag or the value after one.
    fn is_place_part(arguments: &[String], index: usize) -> bool {
        let flag_or_value = &arguments[index.saturating_sub(1)..=index];
        flag_or_value
            .iter()
            .any(|argument| Self::REPLACED.contains(&argument.as_str()))
    }

    fn path(arguments: &[String], name: &str) -> Option<PathBuf> {
        super::option(arguments, name).map(PathBuf::from)
    }

    fn text(root: PathBuf) -> Result<String, String> {
        root.into_os_string()
            .into_string()
            .map_err(|_| "the path of the root is not valid UTF-8".to_owned())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::RootPlaceFlags;
    use byckr_machine::NamespaceSeparation;

    fn arguments(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    fn expanded(values: &[&str]) -> Result<Vec<String>, String> {
        NamespaceSeparation::enable_for_tests();
        RootPlaceFlags::expand(arguments(values))
    }

    #[test]
    fn a_volume_and_an_app_become_the_root() {
        let result = expanded(&[
            "verify", "users", "--volume", "/", "--app", "chat", "--json",
        ]);
        let expected = ["verify", "users", "--json", "--root", "/.byckr/chat"];
        assert_eq!(result, Ok(arguments(&expected)));
    }

    #[test]
    fn a_folder_and_an_app_become_the_root() {
        let result = expanded(&[
            "namespace",
            "list",
            "--app",
            "chat",
            "--folder",
            "/mnt/team",
        ]);
        let expected = ["namespace", "list", "--root", "/mnt/team/.byckr/chat"];
        assert_eq!(result, Ok(arguments(&expected)));
    }

    #[test]
    fn a_volume_with_a_root_is_refused() {
        let error = expanded(&["verify", "--root", "/data", "--volume", "/"]).unwrap_err();
        assert!(error.contains("only one of"), "{error}");
    }

    #[test]
    fn arguments_without_a_new_flag_stay_as_they_are() {
        let values = [
            "get",
            "users",
            "--root",
            "./data",
            "--app-id",
            "com.example.chat",
        ];
        assert_eq!(expanded(&values), Ok(arguments(&values)));
    }
}
