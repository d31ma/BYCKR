use byckr_identity::Identity;

use crate::DatabaseKey;

/// What [`crate::NativeRoot::create_database_placed`] makes: a plain
/// database, one encrypted with a shared key (ADR 0016 section 9), or a
/// protected one with its admin (ADR 0021).
#[derive(Clone, Copy, Debug)]
pub enum NewDatabase<'a> {
    /// Not encrypted and with no identities.
    Plain,
    /// Encrypted with a key derived from this one.
    Encrypted(&'a DatabaseKey),
    /// Protected, with this identity as its admin and trust anchor.
    Protected(&'a Identity),
}
