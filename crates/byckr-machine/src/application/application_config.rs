use std::path::{Path, PathBuf};

use byckr_identity::{Identity, IdentityId};
use byckr_storage_native::AccessTrust;
use byckr_storage_native::layout::NamespaceName;
use byckr_storage_native::{
    DatabaseIdentity, DatabaseKey, LeaseTiming, RootOpenOptions, TempCacheSettings,
};

use crate::{RootConfig, StrictValue};

use super::config_file::ConfigFile;
use super::root_place_settings::RootPlaceSettings;
use super::settings::Settings;

#[derive(Clone, Default)]
pub struct ApplicationConfig {
    /// The path of the root, worked out from [`Self::root_place`].
    pub root: Option<PathBuf>,
    /// `byckr.root`, `byckr.volume`, `byckr.folder` and `byckr.app`, or the
    /// flags over them: how the root was named (ADR 0036 section 7).
    pub root_place: RootPlaceSettings,
    pub storage: RootConfig,
    pub schema: Option<PathBuf>,
    pub credentials: Option<(String, String)>,
    /// The secret `byckr.encryption.key` names, which opens an encrypted
    /// `.vdbx` database (ADR 0016 section 9).
    pub database_key: Option<DatabaseKey>,
    /// `byckr.encryption.file`: a `.vdbx` database this configuration
    /// creates is encrypted with [`Self::database_key`]. Off by default.
    pub encrypt_databases: bool,
    /// Memory a session holding the root's exclusive lease keeps for warm
    /// reads (ADR 0014). `None` is the default budget; zero turns it off.
    pub hot_set_bytes: Option<usize>,
    /// `byckr.tempCache`, or `--temp-cache`, `--temp-cache-bytes` and
    /// `--temp-cache-dir`: the temp-disk read tier (ADR 0030 section 7).
    pub temp_cache: TempCacheSettings,
    /// `byckr.identity`: the key reference of the
    /// application identity a protected `.vdbx` database opens with
    /// (ADR 0021).
    pub identity_reference: Option<String>,
    /// `byckr.trustAnchor`: the identifier of the
    /// admin a protected database must have been created by.
    pub trust_anchor: Option<String>,
    /// Trust a protected database's creator, whoever it is, instead of a
    /// pinned anchor (`--trust-on-first-use`). Off by default.
    pub trust_on_first_use: bool,
    /// The identity [`Self::open_identity`] opened from the settings above.
    pub identity: Option<DatabaseIdentity>,
    /// `byckr.allowSystemDisk`: admit a root on the system disk (ADR 0032
    /// section 3.1). Off by default.
    pub allow_system_disk: bool,
    /// `byckr.appId`: the app whose own data folder may hold the root
    /// (ADR 0032 section 3.2).
    pub app_id: Option<String>,
    /// `byckr exec --namespace`: the namespace of requests that name none
    /// (ADR 0033 section 3). `None` means `public`.
    pub namespace: Option<NamespaceName>,
    /// `byckr.lease`: the root lease's heartbeat and takeover time
    /// (ADR 0033 section 4). `None` keeps the default 5 and 20 seconds.
    pub lease_timing: Option<LeaseTiming>,
}

impl ApplicationConfig {
    const DEFAULT_FILE: &'static str = "application.json";
    const RENAMED_SECTIONS: [&'static str; 2] = ["fylo", "yckr"];

    /// `options` with this configuration's database key and identity, so
    /// an encrypted `.vdbx` root opens unlocked and a protected one opens
    /// as the identity. A directory root ignores both.
    #[must_use]
    pub fn with_database_access(&self, options: RootOpenOptions) -> RootOpenOptions {
        let options = self.with_key(options);
        self.with_identity(options)
    }

    /// Open the identity [`Self::identity_reference`] names, trusted as
    /// [`Self::trust_anchor`] or [`Self::trust_on_first_use`] say; no
    /// identity when none is named.
    ///
    /// # Errors
    /// Fails for a key reference that does not open, an anchor that is not
    /// an identifier, or both an anchor and trust on first use.
    pub fn open_identity(&mut self) -> Result<(), String> {
        self.identity = self
            .identity_reference
            .as_deref()
            .map(|reference| self.opened_identity(reference))
            .transpose()?;
        Ok(())
    }

    fn opened_identity(&self, reference: &str) -> Result<DatabaseIdentity, String> {
        let identity = Identity::from_reference(reference).map_err(|error| error.to_string())?;
        let trust = Self::trust(self.trust_anchor.as_deref(), self.trust_on_first_use)?;
        Ok(DatabaseIdentity::new(identity, trust))
    }

    fn trust(anchor: Option<&str>, first_use: bool) -> Result<AccessTrust, String> {
        match (anchor, first_use) {
            (Some(_), true) => {
                Err("a pinned trust anchor and --trust-on-first-use exclude each other".into())
            }
            (Some(anchor), false) => IdentityId::parse(anchor)
                .map(AccessTrust::Pinned)
                .map_err(|error| error.to_string()),
            (None, true) => Ok(AccessTrust::FirstUse),
            (None, false) => Ok(AccessTrust::Unpinned),
        }
    }

    fn with_key(&self, options: RootOpenOptions) -> RootOpenOptions {
        match &self.database_key {
            Some(key) => options.with_database_key(key.clone()),
            None => options,
        }
    }

    fn with_identity(&self, options: RootOpenOptions) -> RootOpenOptions {
        match &self.identity {
            Some(identity) => options.with_identity(identity.clone()),
            None => options,
        }
    }

    /// The key a `.vdbx` database this configuration creates is encrypted
    /// with: `Some` only under `byckr.encryption.file`.
    #[must_use]
    pub fn creation_key(&self) -> Option<&DatabaseKey> {
        self.database_key
            .as_ref()
            .filter(|_| self.encrypt_databases)
    }

    /// # Errors
    /// Fails for unreadable files, invalid settings or secret references, and exceeded limits.
    pub fn load(path: Option<&Path>) -> Result<Self, String> {
        Self::load_at(path, RootPlaceSettings::default())
    }

    /// [`Self::load`] with the place the command line names over the place
    /// the file names.
    ///
    /// # Errors
    /// Fails as [`Self::load`] does, and for a place that gives no root.
    pub fn load_at(path: Option<&Path>, flags: RootPlaceSettings) -> Result<Self, String> {
        let mut config = Self::read(path)?;
        config.name_root(flags)?;
        config.open_identity()?;
        Ok(config)
    }

    /// The root that `flags` and the file name together. This opens no
    /// identity.
    ///
    /// # Errors
    /// Fails for an unreadable or invalid file, and for a place that gives no
    /// root.
    pub fn root_at(
        path: Option<&Path>,
        flags: RootPlaceSettings,
    ) -> Result<Option<PathBuf>, String> {
        let mut config = Self::read(path)?;
        config.name_root(flags)?;
        Ok(config.root)
    }

    fn name_root(&mut self, flags: RootPlaceSettings) -> Result<(), String> {
        self.root_place = flags.over(std::mem::take(&mut self.root_place));
        self.root = self.root_place.root()?;
        Ok(())
    }

    fn read(path: Option<&Path>) -> Result<Self, String> {
        let file = Self::file(path)?;
        let source = ConfigFile::read(&file, path.is_none())?;
        let config = source
            .as_deref()
            .map(|source| Self::parse(source, &file))
            .transpose()?;
        Ok(config.unwrap_or_default())
    }

    /// The database key the secret reference `reference` names, resolved
    /// as `byckr.encryption.key` is (ADR 0016 section 9): a complete
    /// `${NAME}` reference, never a literal secret, read from the
    /// environment or else from the `.env` file beside the configuration
    /// file `path` names (default `./application.json`), and at least 32
    /// UTF-8 bytes long. `option` names the setting in errors, which never
    /// show the secret. `byckr rekey --new-key` names the new key this way.
    ///
    /// # Errors
    /// Fails for a literal or malformed reference, a missing or invalid
    /// secret, and a secret shorter than 32 bytes.
    pub fn database_key_reference(
        path: Option<&Path>,
        reference: &str,
        option: &str,
    ) -> Result<DatabaseKey, String> {
        let file = Self::file(path)?;
        let directory = file
            .parent()
            .ok_or("configuration file has no parent directory")?;
        Settings::database_key(reference, option, directory)
    }

    /// The configuration file `path` names, or `./application.json`.
    fn file(path: Option<&Path>) -> Result<PathBuf, String> {
        let directory =
            std::env::current_dir().map_err(|_| "cannot resolve configuration directory")?;
        Ok(path.map_or_else(
            || directory.join(Self::DEFAULT_FILE),
            |path| directory.join(path),
        ))
    }

    fn parse(source: &str, file: &Path) -> Result<Self, String> {
        let value = serde_json::from_str::<StrictValue>(source)
            .map_err(|error| {
                format!(
                    "invalid application.json at line {}, column {}",
                    error.line(),
                    error.column()
                )
            })?
            .into_inner();
        let document = Settings::object(&value, Self::DEFAULT_FILE)?;
        Self::refuse_renamed_section(document)?;
        let config = document
            .get(Settings::SECTION)
            .map(|value| Settings::load(value, file))
            .transpose()?;
        Ok(config.unwrap_or_default())
    }

    /// A file that still names the `fylo` or `yckr` section is refused, so
    /// a renamed root, key or identity is never left out without a word.
    fn refuse_renamed_section(
        document: &serde_json::Map<String, serde_json::Value>,
    ) -> Result<(), String> {
        Self::renamed_section(document).map_or(Ok(()), |name| Err(Self::renamed_error(name)))
    }

    fn renamed_section(
        document: &serde_json::Map<String, serde_json::Value>,
    ) -> Option<&'static str> {
        Self::RENAMED_SECTIONS
            .into_iter()
            .find(|name| document.contains_key(*name))
    }

    fn renamed_error(name: &str) -> String {
        format!(
            "the \"{name}\" section of application.json is now \"{section}\"; rename the key to \"{section}\"",
            section = Settings::SECTION
        )
    }
}
