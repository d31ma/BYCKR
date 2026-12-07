/// What a host was told on its command line and in its configuration file
/// about where a root may live (ADR 0032 section 3). No environment
/// variable takes part.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct PlacementSettings {
    /// `--allow-system-disk` was given.
    pub allow_flag: bool,
    /// `byckr.allowSystemDisk` is `true`.
    pub allow_config: bool,
    /// The value of `--app-id`.
    pub app_id_flag: Option<String>,
    /// The value of `byckr.appId`.
    pub app_id_config: Option<String>,
}
