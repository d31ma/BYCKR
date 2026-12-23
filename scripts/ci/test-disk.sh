#!/usr/bin/env bash
# shellcheck shell=bash
#
# BYCKR test disks (ADR 0033 section 12) for Linux and macOS.
#
#   scripts/ci/test-disk.sh make --folder <dir> --mount <dir> [--size-gib <n>]
#   scripts/ci/test-disk.sh run --mount <dir> [--owner <name>] -- <command> [<argument>...]
#   scripts/ci/test-disk.sh detach --mount <dir> [--folder <dir> --delete]
#   scripts/ci/test-disk.sh status --mount <dir>
#
# make: creates a small sparse disk image in <folder> (ext4 on Linux, APFS on
# macOS) and attaches it at <mount>. The folder must be on a disk that is not
# the boot disk (GitHub Linux runners: /mnt). Used on laptops and GitHub
# runners. The lanes on the build Mac never use it: the macOS lane uses
# scripts/ci/test-image.sh, the Windows VM has its own disk, and the
# Linux lane mounts a Docker volume (scripts/ci/linux-lane.sh).
#
# run: runs one job on a mounted test disk. It checks that <mount> is a mount
# point other than /, writes and deletes a probe file, needs 1 GiB free,
# removes job folders older than 24 hours whose process is gone, then runs the
# command with BYCKR_TEST_ROOT=<mount>/roots/<owner>-<host>-<pid> and removes
# that folder on every exit path.
#
# On failure it prints "BYCKR test disk not ready: <reason>" and exits 1. It
# never falls back to another folder. An image folder is refused on each volume
# in BYCKR_PRODUCTION_VOLUMES (separated by colons).

set -o pipefail

byckr_disk_image_name() {
  echo "fylo-test-disk"
}

byckr_disk_volume_name() {
  echo "FYLOTEST"
}

byckr_disk_default_size_gib() {
  echo 8
}

byckr_disk_check_seconds() {
  echo 10
}

byckr_disk_minimum_free_kib() {
  echo $((1024 * 1024))
}

byckr_disk_stale_minutes() {
  echo $((24 * 60))
}

byckr_disk_say() {
  echo "=== byckr test disk $(date +%H:%M:%S): $*" >&2
}

byckr_disk_fail() {
  echo "BYCKR test disk not ready: $*" >&2
  return 1
}

byckr_disk_system() {
  uname -s
}

byckr_disk_wait_for() {
  local pid="$1" limit="$2" tenths=0
  while kill -0 "$pid" 2> /dev/null; do
    if [ "$tenths" -ge "$((limit * 10))" ]; then return 1; fi
    sleep 0.1
    tenths=$((tenths + 1))
  done
}

byckr_disk_within() {
  local limit="$1" pid
  shift
  "$@" < /dev/null &
  pid=$!
  if byckr_disk_wait_for "$pid" "$limit"; then wait "$pid"; return; fi
  kill "$pid" 2> /dev/null
  return 124
}

byckr_disk_real_path() {
  (cd "$1" 2> /dev/null && pwd -P)
}

byckr_disk_on_production() {
  local folder="$1/" volume volumes
  IFS=: read -r -a volumes <<< "${BYCKR_PRODUCTION_VOLUMES:-}"
  for volume in "${volumes[@]}"; do
    case "$folder" in "${volume%/}"/*) return 0 ;; esac
  done
  return 1
}

byckr_disk_production_problem() {
  if byckr_disk_on_production "$1"; then echo "$1 is on a production volume (BYCKR_PRODUCTION_VOLUMES)"; return; fi
  case "$1/" in
    /Volumes/*/fylo-test/* | /Volumes/*/test-disks/*) echo "$1 holds the build Mac's lane images; each lane attaches only its own image" ;;
    *) echo none ;;
  esac
}

byckr_disk_require_allowed_place() {
  local problem
  problem="$(byckr_disk_production_problem "$1")"
  if [ "$problem" = none ]; then return 0; fi
  byckr_disk_fail "$problem"
}

byckr_disk_mounted_on() {
  df -P "$1" 2> /dev/null | awk 'NR == 2 { print $NF }'
}

byckr_disk_is_mount_point() {
  local real
  real="$(byckr_disk_real_path "$1")" || return 1
  [ "$real" != / ] && [ "$(byckr_disk_mounted_on "$real")" = "$real" ]
}

byckr_disk_require_mount_point() {
  byckr_disk_within "$(byckr_disk_check_seconds)" byckr_disk_is_mount_point "$1" && return 0
  byckr_disk_fail "$1 is not a mounted test disk (not a mount point, or it is /)"
}

byckr_disk_linux_whole_disk() {
  local numbers
  numbers="$(findmnt -n -o MAJ:MIN --target "$1" 2> /dev/null | tr -d ' ')"
  readlink -e "/sys/dev/block/$numbers" 2> /dev/null | sed -n 's#.*/block/\([^/]*\).*#\1#p'
}

byckr_disk_device() {
  df -P "$1" 2> /dev/null | awk 'NR == 2 { print $1 }'
}

byckr_disk_macos_whole_disk() {
  diskutil info "$(byckr_disk_device "$1")" 2> /dev/null | awk -F': *' '/Part of Whole/ { print $2 }'
}

byckr_disk_whole_disk() {
  case "$(byckr_disk_system)" in
    Darwin) byckr_disk_macos_whole_disk "$1" ;;
    *) byckr_disk_linux_whole_disk "$1" ;;
  esac
}

byckr_disk_boot_problem() {
  local folder_disk="$1" boot_disk="$2"
  if [ -z "$folder_disk" ] || [ -z "$boot_disk" ]; then echo "could not tell which disk holds it"; return; fi
  if [ "$folder_disk" = "$boot_disk" ]; then echo "it is on the boot disk ($boot_disk)"; return; fi
  echo none
}

byckr_disk_require_data_disk() {
  local problem
  problem="$(byckr_disk_boot_problem "$(byckr_disk_whole_disk "$1")" "$(byckr_disk_whole_disk /)")"
  if [ "$problem" = none ]; then return 0; fi
  byckr_disk_fail "the image folder $1 must be on a disk that is not the boot disk, but $problem"
}

byckr_disk_write_probe() {
  local probe="$1/.fylo-write-probe-$$"
  : > "$probe" 2> "$2" && rm -f "$probe" 2>> "$2"
}

byckr_disk_probe_problem() {
  case "$1" in
    0) echo none ;;
    124) echo "stuck: the write probe did not finish within $(byckr_disk_check_seconds) s" ;;
    *) echo "not writable: $(tr '\n' ' ' < "$2")" ;;
  esac
}

byckr_disk_require_writable() {
  local errors status problem
  errors="$(mktemp)"
  byckr_disk_within "$(byckr_disk_check_seconds)" byckr_disk_write_probe "$1" "$errors"
  status=$?
  problem="$(byckr_disk_probe_problem "$status" "$errors")"
  rm -f "$errors"
  if [ "$problem" = none ]; then return 0; fi
  byckr_disk_fail "$1 is mounted but $problem"
}

byckr_disk_free_kib() {
  df -Pk "$1" | awk 'NR == 2 { print $4 }'
}

byckr_disk_require_space() {
  local free
  free="$(byckr_disk_free_kib "$1")"
  if [ "${free:-0}" -ge "$(byckr_disk_minimum_free_kib)" ]; then return 0; fi
  byckr_disk_fail "only ${free:-0} KiB free on $1 (1 GiB needed)"
}

byckr_disk_as_root() {
  if [ "$(id -u)" -eq 0 ]; then "$@"; return; fi
  sudo "$@"
}

byckr_disk_linux_image() {
  echo "$1/$(byckr_disk_image_name).ext4"
}

byckr_disk_linux_create() {
  local image="$1" size="$2"
  [ -f "$image" ] && return 0
  byckr_disk_say "creating $image (sparse ext4, $size GiB maximum)"
  truncate -s "${size}G" "$image" || return 1
  mkfs.ext4 -q -F -L "$(byckr_disk_volume_name)" "$image" >&2
}

byckr_disk_linux_attach() {
  local image="$1" mount_point="$2"
  byckr_disk_say "attaching $image at $mount_point"
  byckr_disk_as_root mkdir -p "$mount_point" || return 1
  byckr_disk_as_root mount -o loop,discard "$image" "$mount_point" || return 1
  byckr_disk_as_root chown "$(id -u):$(id -g)" "$mount_point"
}

byckr_disk_macos_image() {
  echo "$1/$(byckr_disk_image_name).sparsebundle"
}

byckr_disk_macos_has_image_tool() {
  diskutil image > /dev/null 2>&1
}

byckr_disk_macos_create_with_diskutil() {
  diskutil image create blank --format UDSB --fs APFS --volumeName "$(byckr_disk_volume_name)" --size "$(($2 * 1024 * 1024 * 1024))" "$1" >&2
}

byckr_disk_macos_create_with_hdiutil() {
  hdiutil create -size "${2}g" -type SPARSEBUNDLE -fs APFS -volname "$(byckr_disk_volume_name)" "$1" >&2
}

byckr_disk_macos_create() {
  local image="$1" size="$2"
  [ -d "$image" ] && return 0
  byckr_disk_say "creating $image (sparse APFS, $size GiB maximum)"
  if byckr_disk_macos_has_image_tool; then byckr_disk_macos_create_with_diskutil "$image" "$size"; return; fi
  byckr_disk_macos_create_with_hdiutil "$image" "$size"
}

byckr_disk_macos_attach() {
  local image="$1" mount_point="$2"
  byckr_disk_say "attaching $image at $mount_point"
  mkdir -p "$mount_point" || return 1
  if byckr_disk_macos_has_image_tool; then
    diskutil image attach --mountOptions nobrowse --mountPoint "$mount_point" "$image" >&2
    return
  fi
  hdiutil attach -nobrowse -mountpoint "$mount_point" "$image" >&2
}

byckr_disk_image_path() {
  case "$(byckr_disk_system)" in
    Darwin) byckr_disk_macos_image "$1" ;;
    *) byckr_disk_linux_image "$1" ;;
  esac
}

byckr_disk_create() {
  case "$(byckr_disk_system)" in
    Darwin) byckr_disk_macos_create "$1" "$2" ;;
    *) byckr_disk_linux_create "$1" "$2" ;;
  esac
}

byckr_disk_attach() {
  case "$(byckr_disk_system)" in
    Darwin) byckr_disk_macos_attach "$1" "$2" ;;
    *) byckr_disk_linux_attach "$1" "$2" ;;
  esac
}

byckr_disk_unmount() {
  case "$(byckr_disk_system)" in
    Darwin) diskutil eject "$1" >&2 ;;
    *) byckr_disk_as_root umount "$1" ;;
  esac
}

byckr_disk_publish() {
  echo "test disk: $1"
}

byckr_disk_attach_new() {
  local folder="$1" mount_point="$2" size="$3" image
  image="$(byckr_disk_image_path "$folder")"
  byckr_disk_create "$image" "$size" || { byckr_disk_fail "could not create $image"; return 1; }
  byckr_disk_attach "$image" "$mount_point" || { byckr_disk_fail "could not attach $image at $mount_point"; return 1; }
  byckr_disk_require_mount_point "$mount_point"
}

byckr_disk_make() {
  local folder="$1" mount_point="$2" size="$3"
  byckr_disk_require_allowed_place "$folder" || return 1
  byckr_disk_require_allowed_place "$mount_point" || return 1
  mkdir -p "$folder" || { byckr_disk_fail "cannot create $folder"; return 1; }
  folder="$(byckr_disk_real_path "$folder")"
  byckr_disk_require_data_disk "$folder" || return 1
  if ! byckr_disk_is_mount_point "$mount_point"; then byckr_disk_attach_new "$folder" "$mount_point" "$size" || return 1; fi
  byckr_disk_require_writable "$mount_point" || return 1
  byckr_disk_publish "$(byckr_disk_real_path "$mount_point")"
}

byckr_disk_host() {
  local host
  host="$(hostname 2> /dev/null | cut -d. -f1 | tr -cd 'A-Za-z0-9')"
  echo "${host:-host}"
}

byckr_disk_job_host() {
  local name="${1%-*}"
  echo "${name##*-}"
}

byckr_disk_job_pid() {
  echo "${1##*-}"
}

byckr_disk_job_recent() {
  [ -n "$(find "$1" -maxdepth 0 -mmin -"$(byckr_disk_stale_minutes)" 2> /dev/null)" ]
}

byckr_disk_job_alive() {
  local name
  name="$(basename "$1")"
  [ "$(byckr_disk_job_host "$name")" = "$(byckr_disk_host)" ] || { byckr_disk_job_recent "$1"; return; }
  kill -0 "$(byckr_disk_job_pid "$name")" 2> /dev/null
}

byckr_disk_sweep_one() {
  byckr_disk_job_alive "$1" && return 0
  byckr_disk_say "removing the leftover job folder $1"
  rm -rf "$1"
}

byckr_disk_sweep() {
  local folder
  while IFS= read -r folder; do
    byckr_disk_sweep_one "$folder"
  done < <(find "$1/roots" -mindepth 1 -maxdepth 1 -type d -mmin +"$(byckr_disk_stale_minutes)" 2> /dev/null)
}

byckr_disk_clean_owner() {
  local owner
  owner="$(printf '%s' "$1" | tr -c 'A-Za-z0-9-' '-')"
  echo "${owner:-job}"
}

byckr_disk_job_folder() {
  echo "$1/roots/$(byckr_disk_clean_owner "$2")-$(byckr_disk_host)-$$"
}

byckr_disk_remove_job() {
  rm -rf "$1"
  byckr_disk_say "removed $1"
}

byckr_disk_run_job() {
  local folder="$1" status
  shift
  mkdir -p "$folder" || { byckr_disk_fail "cannot create $folder"; return 1; }
  byckr_disk_say "BYCKR_TEST_ROOT=$folder"
  trap 'byckr_disk_remove_job "$folder"; exit 130' INT TERM
  BYCKR_TEST_ROOT="$folder" "$@"
  status=$?
  trap - INT TERM
  byckr_disk_remove_job "$folder"
  return "$status"
}

byckr_disk_run() {
  local mount_point="$1" owner="$2"
  shift 2
  byckr_disk_require_mount_point "$mount_point" || return 1
  mount_point="$(byckr_disk_real_path "$mount_point")"
  byckr_disk_require_allowed_place "$mount_point" || return 1
  byckr_disk_require_writable "$mount_point" || return 1
  byckr_disk_require_space "$mount_point" || return 1
  byckr_disk_sweep "$mount_point"
  byckr_disk_run_job "$(byckr_disk_job_folder "$mount_point" "$owner")" "$@"
}

byckr_disk_live_jobs() {
  local folder
  while IFS= read -r folder; do
    byckr_disk_job_alive "$folder" && echo "$folder"
  done < <(find "$1/roots" -mindepth 1 -maxdepth 1 -type d 2> /dev/null)
}

byckr_disk_delete_image() {
  local image
  [ -n "$1" ] || { byckr_disk_fail "--delete needs --folder"; return 1; }
  image="$(byckr_disk_image_path "$1")"
  byckr_disk_say "deleting $image"
  rm -rf "$image"
}

byckr_disk_detach() {
  local mount_point="$1" folder="$2" delete="$3" jobs
  byckr_disk_is_mount_point "$mount_point" || { byckr_disk_say "$mount_point is not attached"; return 0; }
  jobs="$(byckr_disk_live_jobs "$mount_point")"
  [ -z "$jobs" ] || { byckr_disk_say "jobs still use the disk, so it stays attached:"; echo "$jobs" >&2; return 1; }
  byckr_disk_say "detaching $mount_point"
  byckr_disk_unmount "$mount_point" || return 1
  [ "$delete" = yes ] || return 0
  byckr_disk_delete_image "$folder"
}

byckr_disk_status() {
  byckr_disk_is_mount_point "$1" || { echo "not attached: $1"; return 1; }
  df -Ph "$1"
  byckr_disk_live_jobs "$1"
}

byckr_disk_usage() {
  sed -n '4,9p' "$0" | sed 's/^# \{0,1\}//' >&2
  return 2
}

byckr_disk_main() {
  local command="${1:-}" folder="" mount_point="" owner="${BYCKR_TEST_OWNER:-${MAC_HEAVY_OWNER:-job}}"
  local size delete=no
  size="$(byckr_disk_default_size_gib)"
  [ "$#" -gt 0 ] && shift
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --folder) folder="$2"; shift 2 ;;
      --mount) mount_point="$2"; shift 2 ;;
      --owner) owner="$2"; shift 2 ;;
      --size-gib) size="$2"; shift 2 ;;
      --delete) delete=yes; shift ;;
      --) shift; break ;;
      *) byckr_disk_usage; return ;;
    esac
  done
  [ -n "$mount_point" ] || { byckr_disk_usage; return; }
  case "$command" in
    make) [ -n "$folder" ] || { byckr_disk_usage; return; }; byckr_disk_make "$folder" "$mount_point" "$size" ;;
    run) [ "$#" -gt 0 ] || { byckr_disk_usage; return; }; byckr_disk_run "$mount_point" "$owner" "$@" ;;
    detach) byckr_disk_detach "$mount_point" "$folder" "$delete" ;;
    status) byckr_disk_status "$mount_point" ;;
    *) byckr_disk_usage ;;
  esac
}

byckr_disk_main "$@"
