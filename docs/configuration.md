# Native configuration

BYCKR reads native runtime settings from `application.json`, under the `byckr`
key. Environment variables no longer configure the engine implicitly. Keep
non-secret settings in JSON and secrets in a secret manager or a private `.env`
file beside that JSON file.

```json
{
    "byckr": {
        "root": "./data",
        "schema": "./schemas",
        "strict": true,
        "shard": { "width": 1 },
        "encryption": { "key": "${BYCKR_ENCRYPTION_KEY}" },
        "cipher": { "salt": "${BYCKR_CIPHER_SALT}" }
    }
}
```

The encryption key and cipher salt must be configured together, and must be
secret references, not literal credentials. Omit both when encryption is not
needed. An encrypted `.vdbx` database needs only the key (see
[encrypted databases](#encrypted-databases)). The resolved key must contain at least 32 UTF-8 bytes and the salt must
be nonempty. Start with [application.example.json](../application.example.json)
for a configuration that does not require any secrets or schemas.

## Durability

Every write is in its collection's write-ahead log before it returns
([ADR 0013](adr/0013-collection-write-ahead-log.md)). `byckr.durability` chooses
how hard that log is flushed:

- `"process"` (the default) flushes with `fsync`. Every acknowledged write
  survives process death on every platform, and power loss on Linux and
  Windows. On macOS, power loss can lose writes made after the last
  checkpoint; everything up to the checkpoint survives.
- `"power-loss"` also flushes the drive's cache (`F_FULLFSYNC` on macOS) on
  every group commit, so every acknowledged write survives power loss there
  too. Each commit then costs a full drive flush, several milliseconds on a
  Mac.

```json
{ "byckr": { "durability": "power-loss" } }
```

Before downgrading BYCKR, stop every writer or run `byckr recover` on each
collection: a release older than the write-ahead log refuses a collection
whose log has not been checkpointed, rather than ignore its writes.

## Collection layout

`byckr.layout` chooses how document collections created from now on store
their documents ([ADR 0015](adr/0015-append-only-document-segments.md)):

- `"files"` (the default) keeps one JSON file per document under `docs/`,
  with its metadata in extended attributes.
- `"segments"` keeps documents in a few append-only segment files under
  `segments/`. A read is one positioned read and a broad query a few large
  reads, which matters most when the root sits on a network share. A write
  appends to a file that already exists.

```json
{ "byckr": { "layout": "segments" } }
```

The setting never changes an existing collection. `createCollection` also
takes `"layout"` for one collection, and `byckr layout <collection> --to
segments|files` moves an existing one, after checking the copy against every
document. Raw-file collections, the EFS profile and roots with version control
keep the file layout. A segment collection enforces `.as()` access in BYCKR
but gives records no operating-system owner of their own, so a collection
whose records name other owners needs `--allow-engine-only-access` to move.

`byckr compact <collection>` reclaims the space old versions take,
`byckr export <collection> --out <directory>` writes the one-file-per-document
tree without changing the collection, and `byckr verify-segments` and
`byckr salvage` check and rescue a damaged one. Before downgrading to a release
older than segments, move each segment collection back with
`byckr layout <collection> --to files`; older releases refuse it.

`byckr pack <root> --out app.vdbx` copies a whole directory root, in either
layout, into a new single-file `.vdbx` database, after checking the copy
against every document; `byckr unpack app.vdbx --out <directory>` writes a
database back out as a directory root in the file layout, each collection
as `byckr export` writes it. Pack refuses a root with buckets, version
control or the embedded queue, which a database does not hold yet, and
never replaces an existing file (ADR 0016).

### Where these commands write

Each command writes exactly at the path you give it. BYCKR never moves the
file to another folder; it checks that the path is allowed, by the same rule
as an open (ADR 0032):

| Command         | What it writes                                              |
| --------------- | ----------------------------------------------------------- |
| `byckr create`  | the new database, at the path you name                      |
| `byckr pack`    | the new database, at `--out`                                |
| `byckr rekey`   | the new file beside the database, then renamed over it      |
| `byckr salvage` | the rescued documents, in the `--out` folder                |

A path on the system disk is refused with `ESYSTEMDISK`. To write in your
app's own data folder, pass `--app-id <id>` or set `byckr.appId`:

```bash
byckr create "$HOME/Library/Application Support/com.example.app/app.vdbx" \
    --unprotected --app-id com.example.app
```

In Rust, give the app id to the call: `DatabaseCreation::create_with_options`
takes the same `OpenOptions` as `Root::open`. A pack, a rekey and a salvage
follow the placement their root was opened with
(`RootOpenOptions::with_placement`). The app id of the call counts first. Only
without one does the setting of the whole program count.

In C, name the app in the options of `byckr_open`:

```json
{ "appId": "com.example.app", "create": { "mode": "plain" } }
```

The app id counts for that open only. A wrong id is refused with `EBADREQUEST`
before anything is written. Without `appId`, `byckr_open` works as before. A
library older than this field refuses it as an unknown option.

## Encrypted databases

A `.vdbx` database is plain unless you ask for encryption: it is opt-in per
database and off by default. `byckr.encryption.file` asks for it:

```json
{
    "byckr": {
        "root": "./app.vdbx",
        "encryption": { "key": "${BYCKR_ENCRYPTION_KEY}", "file": true }
    }
}
```

With `file` set, a database this configuration creates (by a session that
finds none at `byckr.root`, by `byckr create`, or by `byckr pack`) seals its
records, dictionaries, schema snapshots and directory with a key derived
from `byckr.encryption.key` (ADR 0016 section 9). `byckr create app.vdbx
--encrypt` and `byckr pack <root> --out app.vdbx --encrypt` ask for it for
one file and also need the key. `file` needs the key, but the key alone with
`file` set needs no cipher salt: the salt pairs with the key only for
`$encrypted` fields. Without `file`, the key and salt configure field
encryption as above, and the key also opens an encrypted database.

An encrypted database opened without its key is locked: it lists no
collections, and a read of a collection and every write fail with `EKEY`.
A different key fails with `EKEY` too. `byckr verify app.vdbx` checks the
file without the key, and `byckr inspect app.vdbx` reports `encrypted` and
`locked`. Losing the key loses the documents: there is no recovery.

`byckr rekey app.vdbx --new-key '${BYCKR_NEW_ENCRYPTION_KEY}'` rewrites an
encrypted database under another key. `--new-key` names the new secret the
way `byckr.encryption.key` names the current one, from the environment or a
`.env` file beside the configuration, and a literal key is refused; the
database opens with `byckr.encryption.key` first, so a wrong one changes
nothing. The new file replaces the old in one rename, so a stop leaves one
or the other whole. Then set `byckr.encryption.key` to the new secret.
`byckr rekey app.vdbx --new-key '${NAME}' --encrypt` encrypts a plain
database and `byckr rekey app.vdbx --decrypt` writes an encrypted one plain.

## Discovery and precedence

The CLI looks for `application.json` in its current working directory. Use
`byckr --config /srv/app/application.json ...` to select a different file. Native
SDKs expose the same selection through an optional `config` path; they do not
load JSON or secret files themselves.

1. Explicit constructor options passed as CLI flags, and explicit CLI flags.
2. Settings in the selected `application.json`.
3. Engine defaults.

A missing automatically discovered file uses defaults. An explicitly selected
missing file, malformed JSON, invalid setting, or unresolved secret reference
fails initialization. Paths inside the configuration, including `root`,
`volume`, `folder` and `schema`, resolve relative to the configuration directory.
An explicit relative `--config` path resolves from the process working directory.
An explicit constructor root or `--root` remains an override, not a path inside
the JSON file.

## The place of the root

There are three ways to name the root. Give only one of them:

| Way                     | Flags                           | Settings                        | The root is            |
| ----------------------- | ------------------------------- | ------------------------------- | ---------------------- |
| The full path           | `--root <path>`                 | `byckr.root`                    | `<path>`               |
| A volume and an app     | `--volume <path> --app <name>`  | `byckr.volume` and `byckr.app`  | `<path>/.byckr/<name>` |
| Another folder, and app | `--folder <path> --app <name>`  | `byckr.folder` and `byckr.app`  | `<path>/.byckr/<name>` |

**Only the full path works in this build.** The other two belong to the new
layout of [ADR 0036](adr/0036-one-hidden-folder-per-volume.md), which is still
switched off. Until the layout release BYCKR refuses `--volume`, `--folder`,
`--app` and their settings with an error, and writes nothing.

The rules, once the layout is switched on:

- `--volume` names the top folder of a mounted disk or share, for example
  `/Volumes/Data`. For a sub folder BYCKR gives an error that names the volume
  root. A disk that is not mounted is an error too.
- `--folder` names any folder. It is for a share where you may write only in a
  sub folder.
- `--app` is the name of the app: 2-64 lowercase letters, digits or `-`, with a
  letter or digit first and last. The name `tool` is refused.
- A place flag replaces the place in `application.json`, and `--app` replaces
  `byckr.app`. So `--app mail` with a `byckr.volume` setting works. `--root`
  replaces all four settings.
- A relative path in `application.json` starts at the folder of that file. A
  relative path in a flag starts at the current folder.

## Secret references

```dotenv
# .env beside application.json; real values must not be committed.
BYCKR_ENCRYPTION_KEY=replace-with-a-secret-of-at-least-32-characters
BYCKR_CIPHER_SALT=replace-with-a-secret-salt
```

Use an exact, whole-value `${NAME}` string to reference a secret. BYCKR resolves
only explicitly referenced names, first from the process's inherited environment,
then from the `.env` beside the selected configuration. The variable name does
not need a product prefix. Unreferenced variables never become engine settings:
the environment holds secrets only, and every setting is a property in
`application.json`.

References are not shell expressions: no commands, recursive expansion, or
embedded interpolation is performed. A missing reference fails with a sanitized
error; secret values are not included in diagnostics. Resolution does not assign
values to the host or child process environment. In particular, `.env` cannot
replace `PATH` or inject dynamic-loader variables into the child process.

Use `.env` only for secrets, not root paths, booleans, schema settings, or shard
width. Keep it out of source control and restrict access (for example,
`chmod 600 .env`). Prefer injected secrets from your deployment's secret manager
in production. Configuration paths and executable paths are trusted bootstrap
input: never accept them from requests, uploads, or tenant-controlled data.

## No environment configuration

BYCKR reads no environment variables for its settings. Put every setting in
`application.json` under the `byckr` key (for example `byckr.root`,
`byckr.schema`, `byckr.strict`, `byckr.shard.width`, `byckr.encryption.key`,
`byckr.cipher.salt`).

`byckr.schema` may also be an object, `{ "path": "./schemas", "autoPush": true }`.
`path` is the folder, and `autoPush` (default `false`) pushes the folder's new
versions into the root's schema registry whenever a write opens the root, as
`byckr schema push` would (ADR 0017 section 3).

CHEX schema validation now runs inside BYCKR, so `byckr.chex.binary` no longer
exists. A configuration that still sets `byckr.chex` fails with a message asking
you to remove it.

Replace native SDK `env` options (file paths or environment maps) with `config`
paths. Separate components such as an application and its embedded dependency
can select separate JSON files and adjacent secret files without changing global
environment state. See [native SDK examples](../clients/README.md).

Installer and release-tool options such as `--verify-provenance` are
command-line flags, not engine configuration.

## Application identities

ADR 0021 names each application by an identity: a P-256 key pair whose
identifier, `fid1:p256:...`, a protected database's policy grants. It
replaces POSTIX, the per-record `uid`, `gid` and `mode` removed in this
release (see [Migrating to protected databases](migrating-to-protected-databases.md)).

```bash
byckr identity create --store keychain:com.example.app   # prints fid1:p256:...
byckr identity show keychain:com.example.app
```

| Reference | Private key |
| --- | --- |
| `file:<path>` | PKCS#8 PEM file, created `0600`. On Unix a file another user owns, or that group or other users can read or write, is refused (`EIDENTITY_EXPOSED`) |
| `keychain:<label>` | macOS keychain item. `YCKR_KEYCHAIN=<path>` uses that keychain file instead of the default keychain, for CI and tests |
| `enclave:<label>` | macOS Secure Enclave key, never exported. Its token blob, usable only by this Mac's Secure Enclave, is a keychain item (`YCKR_KEYCHAIN` applies). Each signature takes milliseconds |
| `creds:<name>` | Linux `systemd-creds` credential, read from `$CREDENTIALS_DIRECTORY` |
| `cng:<name>` | Windows CNG software key storage provider item, per user (DPAPI) |
| `tpm:<name>` | Windows TPM 2.0 key (Microsoft Platform Crypto Provider), never exported. Without a TPM, `EIDENTITY_UNSUPPORTED` |
| `webcrypto:<name>` | Browser only: two non-extractable `CryptoKey`s in the origin's IndexedDB, made by `createWebCryptoIdentity` |

`YCKR_KEYCHAIN` is read by the keychain store itself, like the installer
variables above, and is not engine configuration.

### Root lease timing

A process that owns a root proves it is alive by writing its lease record
every heartbeat. A process that finds another owner's record waits for the
takeover time, on its own clock, and takes the root only if the record did
not change (ADR 0033 section 4). Set the timing under `byckr.lease`:

```json
{ "byckr": { "lease": { "heartbeatSeconds": 5, "takeoverSeconds": 20 } } }
```

| Setting | Default | Meaning |
| ------- | ------- | ------- |
| `byckr.lease.heartbeatSeconds` | `5` | Seconds between heartbeats; decimals allowed, at least 0.01 |
| `byckr.lease.takeoverSeconds` | `20` | Seconds a taker waits for a heartbeat; must be longer than the heartbeat, at most one day |

A taker always waits the longer of its own takeover time and the one the
owner recorded. A clean stop needs no wait. After a crash, a process on the
same machine takes over at once when the owner's process has ended; a
process on another machine waits the takeover time. Rust callers can pass a
`LeaseTiming` to `RootLease::acquire_with_timing` instead.

On a network share, keep the takeover time longer than the heartbeat plus the
client's attribute cache time, with room to spare. A client may show a lease
record that is up to that cache time old: on macOS NFS mounts `acregmin` and
`acdirmin` default to 5 seconds, and a reader on such a mount saw each change
up to 5.0 seconds late (measured on an NFSv3 mount, 2026-11-21). The defaults
(5 and 20 seconds) leave 10 seconds of margin. Do not shorten the takeover
time on a share without measuring that delay first.

### `cng:` keys and passwordless Windows logons

A `cng:` key is protected by DPAPI with the owning user's credentials.
Windows can lose that protection for a session that never gave a password.
On a Windows 11 test machine, an account with no password, signed in over
SSH with a public key, could use its `cng:` keys until a second account
logged on (here a scheduled task running as that account). From then on
the owner's session no longer saw its own keys, and BYCKR reported
`EIDENTITY_NOT_FOUND`, although the key file was still in
`%APPDATA%\Microsoft\Crypto\Keys`. After a reboot the keys worked again.
This is Windows' DPAPI behaviour, not BYCKR's.

- Do not run `byckr identity create` again for that name. The new key would
  replace the existing one, and its identifier, which databases grant,
  would be lost.
- Run a process that uses a `cng:` identity under an account that logs on
  with a password: an interactive sign-in, or a service or scheduled task
  that stores the account's password.
- Or use a `tpm:` identity, which the TPM protects instead of DPAPI.
- To recover a session that has lost its keys, reboot, then sign in with
  a password.

### Protected databases (phase 3)

```bash
byckr create app.vdbx --admin keychain:com.example.admin   # prints the trustAnchor
byckr identity show keychain:com.example.app --json        # the app's publicKey, fpk1:p256:...
byckr access grant app.vdbx --grantee app --key fpk1:p256:... --actions write --collection orders \
    --identity keychain:com.example.admin --trust-anchor fid1:p256:...
byckr access list app.vdbx --identity keychain:com.example.app --trust-anchor fid1:p256:...
byckr access revoke app.vdbx --rule app-collection:orders \
    --identity keychain:com.example.admin --trust-anchor fid1:p256:...
```

```json
{
    "byckr": {
        "root": "./app.vdbx",
        "identity": "keychain:com.example.app",
        "trustAnchor": "fid1:p256:..."
    }
}
```

| Setting | Flag | Meaning |
| --- | --- | --- |
| `byckr.identity` | `--identity <reference>` | The identity a protected database opens with |
| `byckr.trustAnchor` | `--trust-anchor <fid1:...>` | The admin that must have created it |
| | `--trust-on-first-use` | Trust whoever created it, with a warning |

A flag wins over `application.json`. The environment never names the identity
or the anchor. A protected database opened without an anchor fails with `EPOLICY` and
names the anchor to pin. A new database is protected by default: `byckr
create` needs `--admin <reference>` or `--unprotected`, and the machine
protocol (`byckr exec`) creates a missing `.vdbx` protected with the
configured identity as admin, or refuses with `ENOIDENTITY` without one.

In Rust, the `byckr` crate takes the same identity:

```rust
let identity = byckr::Identity::from_reference("keychain:com.example.app")?;
let anchor = byckr::IdentityId::parse("fid1:p256:...")?;
let root = byckr::Root::open(
    "app.vdbx",
    byckr::OpenOptions::default().with_identity(identity, byckr::AccessTrust::Pinned(anchor)),
)?;
```

## Browser and mobile clients

Browser and mobile clients do not spawn the native CLI or implicitly read local
`application.json` or `.env` files. Continue configuring their storage adapters
through explicit host options. Never put secrets in a publicly served JSON file
or bundle a native secret file into Explorer or your website.
