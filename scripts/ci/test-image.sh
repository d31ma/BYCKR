#!/usr/bin/env bash
# shellcheck shell=bash
#
# BYCKR's macOS test image (ADR 0033 section 12): one sparse APFS disk image on
# an external SSD, attached once at a fixed mount point and kept attached
# between jobs. Tests create their roots under BYCKR_TEST_ROOT, which `run`
# sets to <mount>/roots/<owner>-<pid> for one job and removes afterwards.
#
#   scripts/ci/test-image.sh run [--owner <name>] -- <command> [<argument>...]
#   scripts/ci/test-image.sh attach | status | detach | compact | place
#
# BYCKR_TEST_IMAGE_VOLUME is required: the mounted volume that holds the image,
# such as /Volumes/TestDisk. BYCKR_TEST_IMAGE_FOLDER names another folder on that
# volume, BYCKR_TEST_IMAGE another file in the folder. An image is refused on
# each volume in BYCKR_PRODUCTION_VOLUMES (separated by colons). `place` only
# checks that the image may go there.
#
# Run heavy commands through your machine's build queue. It never falls back to another
# folder: when the image cannot be used it prints
# "BYCKR test image not attached: <reason>" and exits 1.

set -o pipefail

byckr_image_file() {
  echo "${BYCKR_TEST_IMAGE:-$(byckr_image_allowed_folder)/fylo-macos-test.sparsebundle}"
}

byckr_image_allowed_folder() {
  echo "${BYCKR_TEST_IMAGE_FOLDER:-$(byckr_image_volume)/fylo-test}"
}

byckr_image_volume() {
  echo "${BYCKR_TEST_IMAGE_VOLUME%/}"
}

byckr_image_mount_point() {
  echo "${BYCKR_TEST_IMAGE_MOUNT:-$HOME/Developer/FyloTestImage}"
}

byckr_image_size_gib() {
  echo "${BYCKR_TEST_IMAGE_SIZE_GIB:-8}"
}

byckr_image_lock() {
  echo "${BYCKR_TEST_IMAGE_LOCK:-$HOME/Library/Caches/mac-locks/fylo-test-image}"
}

byckr_image_check_seconds() {
  echo 10
}

byckr_image_attach_seconds() {
  echo 120
}

byckr_image_lock_wait_seconds() {
  echo 300
}

byckr_image_busy_seconds() {
  echo 30
}

byckr_image_minimum_free_kib() {
  echo $((1024 * 1024))
}

byckr_image_stale_minutes() {
  echo $((24 * 60))
}

byckr_image_say() {
  echo "=== byckr test image $(date +%H:%M:%S): $*" >&2
}

byckr_image_fail() {
  echo "BYCKR test image not attached: $*" >&2
  return 1
}

byckr_image_wait_for() {
  local pid="$1" limit="$2" tenths=0
  while kill -0 "$pid" 2> /dev/null; do
    if [ "$tenths" -ge "$((limit * 10))" ]; then return 1; fi
    sleep 0.1
    tenths=$((tenths + 1))
  done
}

byckr_image_within() {
  local limit="$1" pid
  shift
  "$@" < /dev/null &
  pid=$!
  if byckr_image_wait_for "$pid" "$limit"; then wait "$pid"; return; fi
  kill "$pid" 2> /dev/null
  return 124
}

byckr_image_real_mount_point() {
  local mount_point
  mount_point="$(byckr_image_mount_point)"
  mkdir -p "$mount_point" || return 1
  (cd "$mount_point" && pwd -P)
}

byckr_image_mounted() {
  mount | grep -qF " on $(byckr_image_real_mount_point) ("
}

byckr_image_on_production() {
  local folder="$1/" volume volumes
  IFS=: read -r -a volumes <<< "${BYCKR_PRODUCTION_VOLUMES:-}"
  for volume in "${volumes[@]}"; do
    case "$folder" in "${volume%/}"/*) return 0 ;; esac
  done
  return 1
}

byckr_image_volume_problem() {
  case "$(byckr_image_volume)" in
    "") echo "BYCKR_TEST_IMAGE_VOLUME is not set; name the mounted volume that holds the test image, such as /Volumes/TestDisk" ;;
    /Volumes/?*) echo none ;;
    *) echo "$(byckr_image_volume) is not a volume in /Volumes; a test image never goes on the internal disk" ;;
  esac
}

byckr_image_place_problem() {
  local image="$1" problem
  problem="$(byckr_image_volume_problem)"
  if [ "$problem" != none ]; then echo "$problem"; return; fi
  if byckr_image_on_production "$image"; then echo "$image is on a production volume (BYCKR_PRODUCTION_VOLUMES)"; return; fi
  case "$image" in
    "$(byckr_image_volume)"/*) byckr_image_folder_problem "$image" ;;
    *) echo "$image is not on the test volume $(byckr_image_volume)" ;;
  esac
}

byckr_image_folder_problem() {
  local image="$1"
  case "$image" in
    "$(byckr_image_allowed_folder)"/*.sparsebundle) echo none ;;
    *) echo "$image is not a .sparsebundle in $(byckr_image_allowed_folder); the macOS lane attaches only its own image" ;;
  esac
}

byckr_image_require_place() {
  local problem
  problem="$(byckr_image_place_problem "$(byckr_image_file)")"
  if [ "$problem" = none ]; then return 0; fi
  byckr_image_fail "$problem"
}

byckr_image_volume_mounted() {
  mount | grep -qF " on $(byckr_image_volume) ("
}

byckr_image_folder_readable() {
  ls "$1" > /dev/null 2>&1
}

byckr_image_require_volume() {
  local volume
  volume="$(byckr_image_volume)"
  byckr_image_volume_mounted || { byckr_image_fail "$volume is not mounted (is its SSD plugged in?)"; return 1; }
  byckr_image_within "$(byckr_image_check_seconds)" byckr_image_folder_readable "$volume" && return 0
  byckr_image_fail "$volume did not answer within $(byckr_image_check_seconds) s"
}

byckr_image_create() {
  local image size
  image="$(byckr_image_file)"
  size="$(byckr_image_size_gib)"
  byckr_image_say "creating $image (sparse APFS, $size GiB maximum)"
  mkdir -p "$(dirname "$image")" || return 1
  diskutil image create blank --format UDSB --fs APFS --volumeName FYLOTEST --size "$((size * 1024 * 1024 * 1024))" "$image" >&2
}

byckr_image_require_file() {
  local image
  image="$(byckr_image_file)"
  if byckr_image_within "$(byckr_image_check_seconds)" test -d "$image"; then return 0; fi
  byckr_image_create || byckr_image_fail "hdiutil create of $image failed"
}

byckr_image_attached_elsewhere() {
  local image="$1" mount_point="$2"
  hdiutil info | awk -v image="$image" -v mount_point="$mount_point" '
    /^image-path/ { current = substr($0, index($0, ":") + 2) }
    current == image && /\/dev\/disk/ && NF > 2 && $NF ~ /^\// && $NF != mount_point { found = 1 }
    END { exit found ? 0 : 1 }'
}

byckr_image_require_single_attach() {
  local image mount_point
  image="$(byckr_image_file)"
  mount_point="$(byckr_image_real_mount_point)"
  byckr_image_attached_elsewhere "$image" "$mount_point" || return 0
  byckr_image_fail "$image is already attached at another mount point (hdiutil info); it is never attached twice"
}

byckr_image_run_attach() {
  diskutil image attach --mountOptions nobrowse --mountPoint "$1" "$2" >&2
}

byckr_image_attach_now() {
  local image mount_point
  image="$(byckr_image_file)"
  mount_point="$(byckr_image_real_mount_point)"
  byckr_image_say "attaching $image at $mount_point"
  byckr_image_within "$(byckr_image_attach_seconds)" byckr_image_run_attach "$mount_point" "$image" && byckr_image_mounted && return 0
  byckr_image_fail "hdiutil attach of $image did not finish within $(byckr_image_attach_seconds) s or failed"
}

byckr_image_write_probe() {
  local probe="$1/.fylo-write-probe-$$"
  : > "$probe" 2> "$2" && rm -f "$probe" 2>> "$2"
}

byckr_image_write_problem() {
  local errors status
  errors="$(mktemp)"
  byckr_image_within "$(byckr_image_check_seconds)" byckr_image_write_probe "$(byckr_image_real_mount_point)" "$errors"
  status=$?
  byckr_image_name_problem "$status" "$errors"
  rm -f "$errors"
}

byckr_image_name_problem() {
  case "$1:$(cat "$2")" in
    0:*) echo none ;;
    124:*) echo "stuck: the write probe did not finish within $(byckr_image_check_seconds) s" ;;
    *"Input/output error"*) echo io-error ;;
    *) echo "not writable: $(tr '\n' ' ' < "$2")" ;;
  esac
}

byckr_image_list_users() {
  lsof -w +D "$1" > "$2" 2>&1
}

byckr_image_unused() {
  local users status
  users="$(mktemp)"
  byckr_image_within "$(byckr_image_busy_seconds)" byckr_image_list_users "$(byckr_image_real_mount_point)" "$users"
  status=$?
  byckr_image_show_users "$status" "$users"
  status=$?
  rm -f "$users"
  return "$status"
}

byckr_image_show_users() {
  if [ "$1" -eq 1 ] && [ ! -s "$2" ]; then return 0; fi
  byckr_image_say "the image is in use (or lsof did not answer):"
  sed 's/^/    /' "$2" >&2
  return 1
}

byckr_image_run_detach() {
  diskutil eject "$1" >&2
}

byckr_image_detach_now() {
  local mount_point
  mount_point="$(byckr_image_real_mount_point)"
  byckr_image_say "detaching $mount_point"
  byckr_image_within "$(byckr_image_attach_seconds)" byckr_image_run_detach "$mount_point"
}

byckr_image_reattach() {
  byckr_image_say "the image gives I/O errors; nothing uses it, so it is attached again once"
  byckr_image_detach_now || { byckr_image_fail "hdiutil detach after an I/O error failed"; return 1; }
  byckr_image_attach_now || return 1
  byckr_image_require_writable_once
}

byckr_image_repair_io_error() {
  byckr_image_unused || { byckr_image_fail "the image gives I/O errors but is in use, so it is not attached again"; return 1; }
  byckr_image_reattach
}

byckr_image_require_writable_once() {
  local problem
  problem="$(byckr_image_write_problem)"
  if [ "$problem" = none ]; then return 0; fi
  byckr_image_fail "$(byckr_image_real_mount_point) is mounted but $problem"
}

byckr_image_require_writable() {
  local problem
  problem="$(byckr_image_write_problem)"
  case "$problem" in
    none) return 0 ;;
    io-error) byckr_image_repair_io_error ;;
    *) byckr_image_fail "$(byckr_image_real_mount_point) is mounted but $problem" ;;
  esac
}

byckr_image_lock_owner_alive() {
  local owner
  owner="$(cat "$1/pid" 2> /dev/null)" || return 1
  kill -0 "$owner" 2> /dev/null
}

byckr_image_remove_dead_lock() {
  byckr_image_lock_owner_alive "$1" && return 0
  rm -rf "$1"
}

byckr_image_take_lock() {
  local lock="$1" waited=0
  mkdir -p "$(dirname "$lock")"
  until mkdir "$lock" 2> /dev/null; do
    if [ "$waited" -ge "$(byckr_image_lock_wait_seconds)" ]; then return 1; fi
    byckr_image_remove_dead_lock "$lock"
    sleep 1
    waited=$((waited + 1))
  done
  echo "$$" > "$lock/pid"
}

byckr_image_under_lock() {
  local lock status
  lock="$(byckr_image_lock)"
  byckr_image_take_lock "$lock" || { byckr_image_fail "another job has held $lock for over $(byckr_image_lock_wait_seconds) s"; return 1; }
  "$@"
  status=$?
  rm -rf "$lock"
  return "$status"
}

byckr_image_attach_under_lock() {
  byckr_image_require_place || return 1
  byckr_image_require_volume || return 1
  if byckr_image_mounted; then byckr_image_require_writable; return; fi
  byckr_image_require_file || return 1
  byckr_image_require_single_attach || return 1
  byckr_image_attach_now || return 1
  byckr_image_require_writable
}

byckr_image_ready() {
  byckr_image_under_lock byckr_image_attach_under_lock
}

byckr_image_free_kib() {
  df -k "$(byckr_image_real_mount_point)" | awk 'NR == 2 { print $4 }'
}

byckr_image_require_space() {
  local free
  free="$(byckr_image_free_kib)"
  if [ "${free:-0}" -ge "$(byckr_image_minimum_free_kib)" ]; then return 0; fi
  byckr_image_fail "only ${free:-0} KiB free inside the image (1 GiB needed); run: $0 compact"
}

byckr_image_roots() {
  echo "$(byckr_image_real_mount_point)/roots"
}

byckr_image_job_pid() {
  echo "${1##*-}"
}

byckr_image_job_dead() {
  local pid
  pid="$(byckr_image_job_pid "$(basename "$1")")"
  ! kill -0 "$pid" 2> /dev/null
}

byckr_image_sweep_one() {
  byckr_image_job_dead "$1" || return 0
  byckr_image_say "removing the leftover job folder $1"
  rm -rf "$1"
}

byckr_image_sweep() {
  local folder
  while IFS= read -r folder; do
    byckr_image_sweep_one "$folder"
  done < <(find "$(byckr_image_roots)" -mindepth 1 -maxdepth 1 -type d -mmin +"$(byckr_image_stale_minutes)" 2> /dev/null)
}

byckr_image_clean_owner() {
  local owner
  owner="$(printf '%s' "$1" | tr -c 'A-Za-z0-9-' '-')"
  echo "${owner:-job}"
}

byckr_image_job_folder() {
  echo "$(byckr_image_roots)/$(byckr_image_clean_owner "$1")-$$"
}

byckr_image_remove_job() {
  rm -rf "$1"
  byckr_image_say "removed $1"
}

byckr_image_run_job() {
  local folder="$1" status
  shift
  mkdir -p "$folder" || { byckr_image_fail "cannot create $folder"; return 1; }
  byckr_image_say "BYCKR_TEST_ROOT=$folder"
  trap 'byckr_image_remove_job "$folder"; exit 130' INT TERM
  BYCKR_TEST_ROOT="$folder" "$@"
  status=$?
  trap - INT TERM
  byckr_image_remove_job "$folder"
  return "$status"
}

byckr_image_default_owner() {
  echo "${BYCKR_TEST_OWNER:-${MAC_HEAVY_OWNER:-job}}"
}

byckr_image_command_run() {
  local owner
  owner="$(byckr_image_default_owner)"
  if [ "${1:-}" = --owner ]; then owner="$2"; shift 2; fi
  [ "${1:-}" = -- ] && shift
  [ "$#" -gt 0 ] || { echo "usage: $0 run [--owner <name>] -- <command> [<argument>...]" >&2; return 2; }
  byckr_image_ready || return 1
  byckr_image_require_space || return 1
  byckr_image_sweep
  byckr_image_run_job "$(byckr_image_job_folder "$owner")" "$@"
}

byckr_image_command_attach() {
  byckr_image_ready || return 1
  byckr_image_real_mount_point
}

byckr_image_live_jobs() {
  local folder
  while IFS= read -r folder; do
    byckr_image_job_dead "$folder" || echo "$folder"
  done < <(find "$(byckr_image_roots)" -mindepth 1 -maxdepth 1 -type d 2> /dev/null)
}

byckr_image_detach_under_lock() {
  local jobs
  byckr_image_mounted || { byckr_image_say "not attached"; return 0; }
  jobs="$(byckr_image_live_jobs)"
  [ -z "$jobs" ] || { byckr_image_say "jobs still use the image, so it stays attached:"; echo "$jobs" >&2; return 1; }
  byckr_image_unused || { byckr_image_say "the image is in use, so it stays attached"; return 1; }
  byckr_image_detach_now
}

byckr_image_command_detach() {
  byckr_image_under_lock byckr_image_detach_under_lock
}

byckr_image_compact_under_lock() {
  local image
  image="$(byckr_image_file)"
  byckr_image_require_place || return 1
  byckr_image_mounted && { byckr_image_say "detach the image first; compact runs only on a detached image"; return 1; }
  byckr_image_say "compacting $image"
  hdiutil compact "$image" >&2
}

byckr_image_command_compact() {
  byckr_image_under_lock byckr_image_compact_under_lock
}

byckr_image_command_status() {
  local image mount_point
  image="$(byckr_image_file)"
  mount_point="$(byckr_image_real_mount_point)"
  echo "image: $image ($(du -sh "$image" 2> /dev/null | cut -f1) on disk)"
  byckr_image_mounted && echo "attached: $mount_point, $(byckr_image_free_kib) KiB free" || echo "attached: no"
  echo "jobs: $(byckr_image_live_jobs | wc -l | tr -d ' ')"
}

byckr_image_command_place() {
  byckr_image_require_place || return 1
  echo "allowed: $(byckr_image_file)"
}

byckr_image_main() {
  local command="${1:-}"
  shift
  case "$command" in
    run) byckr_image_command_run "$@" ;;
    attach) byckr_image_command_attach ;;
    detach) byckr_image_command_detach ;;
    compact) byckr_image_command_compact ;;
    status) byckr_image_command_status ;;
    place) byckr_image_command_place ;;
    *) echo "usage: $0 run [--owner <name>] -- <command> | attach | status | detach | compact | place" >&2; return 2 ;;
  esac
}

byckr_image_main "$@"
