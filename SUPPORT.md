# BYCKR Support

## Getting help

Open a focused [GitHub issue](https://github.com/d31ma/BYCKR/issues) for
installation, API, compatibility, and operational questions. Include the BYCKR
version, operating system, architecture, filesystem, runtime version, minimal
reproduction, and the complete safe error code/message.

Do not attach production data, credentials, encryption keys, private endpoint
details, or unredacted roots. Suspected vulnerabilities must be reported
privately through `SECURITY.md`.

## Support boundaries

Support applies only to the exact release, artifact, platform, filesystem or
browser APIs, and deployment profile listed in its compatibility matrix.
Compiler target availability and cross-compilation do not prove runtime
support.

The native engine is the Rust workspace under `crates/`; see
[Native Rust engine](docs/releases/native-engine.md). The `develop` branch is
unreleased: use it for testing, not as the only copy of important data.

Network shares, synchronized folders, unqualified S3-compatible providers,
translated/emulated targets, and browser APIs outside the published matrix are
unsupported unless a release explicitly says otherwise.

## Data safety

Before upgrades or repair:

1. stop every writer for the root;
2. take and verify a backup;
3. retain the previous compatible executable;
4. test restore into a new empty root;
5. follow the release-specific upgrade and rollback guidance.

Never let two versions of BYCKR write the same root at the same time.

## Lifecycle

Support levels, deprecation windows, and compatibility claims use
`docs/releases/support-tiers.md`. CalVer identifies a release but does not by
itself promise a support tier or duration.
