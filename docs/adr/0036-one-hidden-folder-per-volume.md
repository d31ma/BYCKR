# ADR 0036: One hidden folder per volume (`<volume root>/.byckr`)

- Status: **Accepted, not yet built** (2026-12-30). The user made choices 1,
  2 and 3 below. The hub made choices 4, 5 and 6. Slices B1 to B8 build it.
- Date: **2026-12-30**
- Owners: **BYCKR maintainers**
- Amends: **ADR 0033**: section 1 (where the app folder is, and the names of
  BYCKR's own files), section 2 (there is now an `--app` flag), section 4 (what
  BYCKR writes in the volume root), section 5 (the drive rule), section 11 (the
  target of `byckr upgrade-root`) and its release order. Everything else in
  ADR 0033 stays.
- Related: ADR 0016 (`.vdbx`), ADR 0030 (read cache), ADR 0032 (system disk).

## Words

- **Volume**: a mounted disk or network share.
- **Volume root**: the top folder of a volume, for example `/Volumes/Data`,
  `/mnt/data`, `D:\` or `\\server\share\`.
- **Tool folder**: the hidden folder of one tool in the volume root, for
  example `/Volumes/Data/.byckr`.
- **Marker**: a small file that proves that BYCKR made a folder.
- **Old root**: a BYCKR root in the layout from before ADR 0033.

## Context

The user's request, quoted exactly:

> "for `yckr` tools like `byckr` and `hyckr` that have features related to
> external/network drives. There should be a hidden folder at the root of the
> volume/drive the specific tool and all things relating to it"

ADR 0033 puts each app folder directly in the volume root, where everybody
sees it. That does not fit this request.

The layout of ADR 0033 is in the code, but it is switched off. No BYCKR
release has written data in it. So the place can change now without a data
move. After slice L1-5 of ADR 0033 turns the layout on, the same change would
need one.

## Decision

| Choice | Decision | Made by |
| ------ | -------- | ------- |
| 1. One folder per tool, or one for all tools? | One folder per tool: `.byckr` and `.hyckr` | the user |
| 2. Are the records inside the hidden folder? | Yes, everything is inside | the user |
| 3. What does the folder hold? | Data, locks and settings for this volume. No copy of the program | the user |
| 4. What happens with data in old places? | It never moves by itself | the hub |
| 5. What if the volume root is not writable? | Use a ready tool folder, or refuse with a clear message. `--folder` is the one exception | the hub |
| 6. How does a person name the place? | By volume and app: `--volume` and `--app` | the hub |

### 1. The rule for every tool

This is the shared rule. HYCKR records the same text in its own repository.

<!-- shared rule: start -->

1. A tool that keeps data on a volume keeps all of it in **one hidden folder
   in the volume root**. The folder name is a dot and the tool's name:
   `.byckr`, `.hyckr`.
2. Each tool makes, checks and changes **only its own folder**.
3. The folder holds the **data, locks and settings** for this volume. It holds
   no copy of the program. Private keys that belong to a computer, and files
   that belong to one computer, stay on that computer.
4. The folder has a **marker**, `format.json`. A folder with the tool's name
   that is not empty and has no valid marker is **refused**. The tool never
   writes into it.
5. The tool asks the **operating system** for the volume root of a path, after
   links are resolved. It never guesses from the text of the path.
6. The tool never makes this folder in the top folder of the **start disk**.
7. Data in an old place **never moves by itself**. A person starts the move
   with a command. The command copies and checks. The tool never deletes the
   old place.
8. If the folder is there and is writable, the tool uses it. The volume root
   itself does not need to be writable. If the folder is not there and cannot
   be made, the tool **refuses** and says what to do.
9. `--folder <path>` is the only way to use another place. The tool folder is
   then inside `<path>`, and the status output says "not at the volume root".
10. When two computers make the folder at the same time, **one wins** the
    creation of the folder and one wins the creation of the marker. The other
    reads the marker and uses the same folder.

<!-- shared rule: end -->

### 2. The layout

```text
<volume root>/
  .byckr/                              the tool folder
    format.json                        the marker of the tool folder
    settings.json                      settings of this volume, only when there are any
    <app>/                             the app folder of ADR 0033; --root names this folder
      .state/                          app state
        format.json                    the marker of the app folder, with the probe result
        namespaces.lock                held only while a namespace is created or dropped
        trash/                         dropped namespaces
      .collections .buckets .fylo-catalog
                                       three empty guard files with their OLD names
      .<ns>.root-owner.lock            the lock files of namespace <ns>
      .<ns>.root-owner.lock.json
      .<ns>.root-owner.claim.<number>
      .<ns>.root-turn.lock
      <ns>/                            a namespace; the default is "public"
        .state/                        namespace state
        .collections .buckets .fylo-catalog
        <collection>/
          .state/                      index, write-ahead log, deleted items, segments
          <id>.json                    a document
          <id>.<ext>                   a file
          .<id>.<ext>.attrs            metadata, only when the probe chose sidecar files
      <ns>.vdbx                        a namespace kept as one file
```

- **The complete database is in one folder.** To copy all apps of a volume,
  stop BYCKR and copy `.byckr`. The backup rules of ADR 0033 section 1 stay.
- **New names do not use the old tool name.** ADR 0033 wrote `.fylo/`,
  `.<ns>.fylo-root-owner.lock` and `.fylo-attrs`. These are old names. Slice B2
  replaces them with the names above, and changes the format names in
  [`api/storage/v2`](../../api/storage/v2/README.md) in the same way.
- **The guard files keep their old names.** `.collections`, `.buckets` and
  `.fylo-catalog` are the names that old programs look for. An old program finds
  a file where it needs a folder, and stops. A new name would not stop it.
- This ADR does not change the names of extended attributes.

### 3. Names of apps

The rule of ADR 0033 section 2 stays: 2 to 64 characters, only `a-z`, `0-9` and
`-`, and a letter or digit at both ends. This rule already refuses:

- a name that starts with a dot;
- `format.json` and `settings.json`, because they contain a dot.

One name is new in the list of refused names: `tool`, for apps. It stays free,
so that a later ADR can put a copy of the program there.

BYCKR's own folder `.state` starts with a dot. So it can never have the same
name as a namespace or a collection. A person may use the name `state`.

### 4. The marker of the tool folder

`.byckr/format.json` holds:

| Field | Meaning |
| ----- | ------- |
| `format` | the tool and the layout number, as one fixed text |
| `volumeId` | a random id, made once with the folder |
| `createdBy` | the BYCKR version that made the folder |

- Slice B1 adds its schema to `api/storage/v2`.
- BYCKR creates the marker only if there is none ("create new"). It never
  replaces one.
- An **empty** `.byckr` without a marker is allowed. An administrator may have
  made it, or a program stopped before it wrote the marker. BYCKR then writes
  the marker.
- A `.byckr` that is **not empty and has no marker** is refused with
  `ENOTBYCKRROOT`. A marker that BYCKR cannot read, or with an unknown layout
  number, is refused too.
- The marker of each app folder stays, because it holds the probe result.
- A copy of a volume has the same `volumeId`. The id is information for people
  and messages. It is not a lock and gives no right to write.

### 5. The drive rule

ADR 0033 section 5.1 rule 1 said: the parent of the root is a mount point. The
new rule 1 is: **the parent of the root is a folder named `.byckr`, and the
parent of that folder is a mount point.** One level deeper is refused with
`ENOTVOLUMEROOT`. The message names the right path.

These parts do not change:

- The start disk and memory file systems are refused (`ESYSTEMDISK`).
- The opt-out for the start disk (ADR 0033 section 5.3) still admits a root in
  any folder, for tests.
- App mode, phones and the browser keep their data in the app's own folder.
  They have no `.byckr`.

**Windows.** A dot does not hide a folder on Windows. BYCKR also sets the
"hidden" attribute. If this fails, BYCKR goes on. The volume root is a drive
such as `D:\`, a folder where a disk is mounted, or `\\server\share\`.

**Containers.** A mounted folder is a volume root inside the container. On the
host the same folder is a normal folder. The status output prints the full
path, so a person can see which place is used.

### 6. A volume root that is not writable

On many shares a person may write only in a sub folder. BYCKR does this:

1. `.byckr` is there and is writable: use it.
2. `.byckr` is not there: try to make it.
3. It cannot be made: refuse, and write nothing. The message names the full
   path of the folder. It says that an administrator makes this folder once and
   gives it to the user who runs BYCKR.
4. `--folder <path>` (property `byckr.folder`) puts the tool folder at
   `<path>/.byckr`. The mount point test is then not used. The tests for the
   start disk and memory file systems stay.

BYCKR never looks for another writable folder by itself. Two people could then
use two different folders and not know it.

A volume that is completely read-only cannot hold a new database. Making one
there is refused.

### 7. How a person names the place

| Way | Example |
| --- | ------- |
| Volume and app | `--volume /Volumes/Data --app chat` |
| The same, as properties | `byckr.volume` and `byckr.app` |
| The full path | `--root /Volumes/Data/.byckr/chat` |
| Another folder | `--folder /mnt/share/team --app chat` |

- With `--volume`, BYCKR adds `.byckr` itself. A person does not type it.
- `--volume` must name the volume root. If it names a sub folder, BYCKR refuses
  and names the volume root.
- `--root` stays, so a program that passes one path still passes one path.
- Only one of `--root`, `--volume` and `--folder` may be given.

### 8. Data in old places

- Until slice L1-5 turns the new layout on, nothing changes. Old roots work
  fully.
- After that, an old root opens **for reading only**. A write is refused with
  `ELEGACYLAYOUT`, as ADR 0033 section 11 decided. The message names
  `byckr upgrade-root`.
- `byckr upgrade-root` copies an old root into `.byckr/<app>/<ns>`:
  1. It checks first that the free space is the full size plus 10%.
  2. It copies to a temporary name in the tool folder.
  3. It checks every record.
  4. It renames the copy to its final name. A stopped copy is never accepted
     as a database.
  5. It leaves the old root as it was. A person deletes it after a check.
- **Stop every old program first.** Old and new programs lock in different
  places and do not see each other. The guard files stop an old program in the
  new place. Nothing stops an old program from writing in the old root after
  the copy. Such a write is not in the new place.

### 9. What stays outside the volume

- The read cache of ADR 0030. It is in the computer's temp folder, or where
  `--temp-cache-dir` says.
- The lock marker that a `.vdbx` owner writes in the computer's temp folder.
- The data of phone apps, of desktop apps with `--app-id`, and of the browser.
- The BYCKR program itself.

## Slices and release

**This replaces the release order of ADR 0033.** ADR 0033 said that the new
layout ships in the next BYCKR release. Now the next release ships with the new
layout switched off, and slice L1-5 comes after that release. The user accepted
this order on 2026-12-30.

"Before" means: the slice may be on `develop` before the next release. Nothing
changes for a user in that release.

| Slice | Content | Waits for | Next release |
| ----- | ------- | --------- | ------------ |
| B0 | This ADR and the notes in ADR 0033 | - | Before |
| B1 | The tool folder: name, marker, make, open, refuse | B0 | Before |
| B2 | The app folder moves into the tool folder; new names | B1 | Before |
| B3 | The new drive rule | B1 | Before |
| B4 | Windows: the "hidden" attribute, mounted folders, shares | B1, lands after B2 | Before |
| B5 | `--volume`, `--app`, `--folder` and their properties | B2, B3 | Before, only if they are refused while the layout is off |
| L1-5 | ADR 0033: the engine uses the new layout; the switch goes on | B2, B3 | After |
| B6a | `upgrade-root`: list, check and refuse; writes nothing | L1-5 | After |
| B6b | `upgrade-root`: copy documents and files | B6a, L1-6 | After |
| B6c | `upgrade-root`: version control, queue, schemas | B6b | After |
| B7 | Two computers on one network share | B2, L1-3, L1-4 | After |
| B8 | The guide for people: place, backup, move | B6c | After |

- **B2 must land before L1-5.** Then BYCKR never writes data in the place that
  ADR 0033 named first.
- B6a to B6c together are slice L1-10 of ADR 0033 with the new target.
- Network roots stay refused until B7 proves the lock with two real computers.

## Consequences

- One hidden folder holds everything BYCKR keeps on a volume.
- **A person does not see the records in Finder or Explorer** unless hidden
  files are shown.
- **A backup or copy program that skips hidden folders skips the data.** The
  guide (B8) must say this in clear words.
- Server settings that name a path change once, to `<volume>/.byckr/<app>`.
  Slice L1-13 of ADR 0033 changes them anyway, so there is one change, not two.
- An administrator may have to make the folder once on a protected share.

## Alternatives considered

- **One folder `.yckr` for all tools.** Tools of different versions would share
  one marker and one owner. The user chose one folder per tool.
- **Records visible, only locks and state hidden.** The records are easy to
  see, but a copy of only one of the two folders is not complete. The user
  chose everything inside.
- **A copy of the program in the folder.** Everybody who can write to a shared
  volume could change a program that other people start. It needs a signature
  check first. It can be a later ADR.
- **Move old data at the first start.** A stopped move on a network share can
  leave two half copies. The hub chose a command.
- **Use the nearest writable folder.** Two people could use two folders and not
  know it. The hub chose to refuse.
- **Only full paths.** Every person would have to type the hidden folder.

## Verification

- **B1:** two threads make the folder and there is one marker; a folder that is
  not ours is refused; a ready folder works in a read-only parent; without it
  the error is clear.
- **B2:** the layout tests use the new paths; an old root is still refused; the
  guard files have their old names.
- **B3:** the right place is admitted; one level deeper is refused, and the
  message names the right path.
- **B4:** on Windows the attribute is set, and a failure does not stop BYCKR.
- **B5:** the flags give the right path; two of the three place flags together
  are refused.
- **B6a to B6c:** a copy that is stopped at each step is never accepted; the
  records, history, queue and schemas are the same before and after; the old
  root is unchanged.
- **B7:** the second computer is refused while the first one lives, and takes
  over after it stops.

Tests use disk images and temp folders only. They never use a production
volume.
