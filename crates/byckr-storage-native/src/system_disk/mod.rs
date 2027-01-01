//! The rule that a server root lives on a disk that is not the system
//! disk, in the tool folder of a volume root, with its opt-out and app mode
//! (ADR 0032, ADR 0033 section 5, ADR 0036 section 5).

#[cfg(not(target_family = "wasm"))]
mod app_folders;
mod app_id;
#[cfg(target_os = "macos")]
mod apple_disks;
#[cfg(any(test, target_os = "macos"))]
mod bsd_disk_name;
#[cfg(not(target_family = "wasm"))]
mod disk_description;
#[cfg(any(test, windows))]
mod disk_extents;
#[cfg(any(test, target_os = "macos"))]
mod disk_image_table;
#[cfg(not(target_family = "wasm"))]
mod disk_reader;
#[cfg(not(target_family = "wasm"))]
mod disk_source;
#[cfg(any(all(test, unix), target_os = "linux", target_os = "android"))]
mod linux_disks;
#[cfg(any(test, target_os = "linux", target_os = "android"))]
mod mount_table;
mod opt_out_source;
mod placement_kind;
mod placement_report;
mod placement_settings;
mod root_placement;
mod root_role;
#[cfg(all(test, unix))]
mod scratch;
#[cfg(not(target_family = "wasm"))]
mod system_disk_refusal;
#[cfg(not(target_family = "wasm"))]
mod system_disk_rule;
mod test_profile_switch;
#[cfg(any(target_os = "macos", all(test, unix)))]
mod tool_runner;
#[cfg(not(target_family = "wasm"))]
mod volume_place;
#[cfg(not(target_family = "wasm"))]
mod volume_root;
#[cfg(windows)]
mod windows_disks;

pub use app_id::AppId;
pub use opt_out_source::OptOutSource;
pub use placement_kind::PlacementKind;
pub use placement_report::PlacementReport;
pub use placement_settings::PlacementSettings;
pub use root_placement::RootPlacement;
pub(crate) use root_role::RootRole;
#[cfg(not(target_family = "wasm"))]
pub(crate) use system_disk_rule::SystemDiskRule;
#[cfg(not(target_family = "wasm"))]
pub use volume_place::VolumePlace;
#[cfg(not(target_family = "wasm"))]
pub(crate) use volume_root::VolumeRoot;
