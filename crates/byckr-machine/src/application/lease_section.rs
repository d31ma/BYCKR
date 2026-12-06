use std::time::Duration;

use serde_json::Value;

use byckr_storage_native::LeaseTiming;

use super::settings::Settings;

/// `byckr.lease` in `application.json`: `heartbeatSeconds` and
/// `takeoverSeconds`, decimal seconds, each optional (ADR 0033 section 4).
pub(super) struct LeaseSection;

impl LeaseSection {
    pub(super) const KEY: &'static str = "lease";
    const NAME: &'static str = "byckr.lease";
    const HEARTBEAT_KEY: &'static str = "heartbeatSeconds";
    const TAKEOVER_KEY: &'static str = "takeoverSeconds";
    const HEARTBEAT_NAME: &'static str = "byckr.lease.heartbeatSeconds";
    const TAKEOVER_NAME: &'static str = "byckr.lease.takeoverSeconds";

    pub(super) fn load(value: Option<&Value>) -> Result<Option<LeaseTiming>, String> {
        value.map(Self::read).transpose()
    }

    fn read(value: &Value) -> Result<LeaseTiming, String> {
        let section = Settings::object(value, Self::NAME)?;
        Settings::known_keys(
            section,
            &[Self::HEARTBEAT_KEY, Self::TAKEOVER_KEY],
            Self::NAME,
        )?;
        let heartbeat = Self::seconds(section.get(Self::HEARTBEAT_KEY), Self::HEARTBEAT_NAME)?;
        let takeover = Self::seconds(section.get(Self::TAKEOVER_KEY), Self::TAKEOVER_NAME)?;
        LeaseTiming::with_defaults(heartbeat, takeover).map_err(|error| error.to_string())
    }

    fn seconds(value: Option<&Value>, name: &str) -> Result<Option<Duration>, String> {
        value.map(|value| Self::duration(value, name)).transpose()
    }

    fn duration(value: &Value, name: &str) -> Result<Duration, String> {
        value
            .as_f64()
            .filter(|seconds| seconds.is_finite() && *seconds > 0.0)
            .and_then(|seconds| Duration::try_from_secs_f64(seconds).ok())
            .ok_or_else(|| format!("{name} must be a positive number of seconds"))
    }
}
