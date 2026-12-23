#!/usr/bin/env bash
# shellcheck shell=bash
#
# BYCKR's Linux lane on the build Mac (ADR 0033 section 12): runs a command in
# a Linux container in Colima's VM, with BYCKR's test disk mounted at /data.
#
#   MAC_HEAVY_COORDINATOR=fylo mac-heavy --owner <name> --vm=colima -- \
#     scripts/ci/linux-lane.sh [--image <image>] [--owner <name>] -- <command>
#   scripts/ci/linux-lane.sh [--owner <name>] --show-volumes
#
# The test disk is the named Docker volume fylo-test-volume. Docker keeps its
# volumes on Colima's data disk (/mnt/lima-colima), which is a file on the
# external SSD and not the VM's boot disk, so it passes the drive rule. No image
# file, no loop device and no --privileged are needed.
#
# The command runs in a copy of this worktree's files (tracked and untracked,
# not ignored) at /build/src, with CARGO_TARGET_DIR=/build/target on the
# owner's own build volume fylo-linux-lane-build-<owner>, which is kept
# between runs (TMPDIR is /build/tmp there too, an ext4 folder, never the
# container's overlay /tmp). The owner is --owner, else BYCKR_TEST_OWNER or
# MAC_HEAVY_OWNER, else the worktree's folder name; BYCKR_LINUX_BUILD_VOLUME
# names another volume. One volume per owner, and sources extracted with
# fresh modification times (tar -m), so cargo never reuses crates another
# worktree built from other sources. --show-volumes prints the volumes a run
# would use and exits, without Docker.
# Core dumps are off, because the crash tests abort children on purpose. It runs through
# scripts/ci/test-disk.sh run --mount /data, so BYCKR_TEST_ROOT is a job folder
# on the test disk that is removed afterwards.
#
# It starts Colima when docker does not answer, and stops it again only if it
# started it.

set -o pipefail

byckr_lane_colima_env() {
  echo "${BYCKR_COLIMA_ENV:-$HOME/.local/share/tachyon-ci/docker-linux/colima-env.zsh}"
}

byckr_lane_test_volume() {
  echo "${BYCKR_LINUX_TEST_VOLUME:-fylo-test-volume}"
}

byckr_lane_build_volume() {
  echo "${BYCKR_LINUX_BUILD_VOLUME:-fylo-linux-lane-build-$(byckr_lane_volume_name_part "$1")}"
}

byckr_lane_volume_name_part() {
  printf '%s' "$1" | tr -c 'A-Za-z0-9_.-' '-'
}

byckr_lane_default_owner() {
  local folder
  folder="$(git rev-parse --show-toplevel 2> /dev/null)" || folder="$PWD"
  echo "${BYCKR_TEST_OWNER:-${MAC_HEAVY_OWNER:-$(basename "$folder")}}"
}

byckr_lane_show_volumes() {
  echo "test $(byckr_lane_test_volume)"
  echo "build $(byckr_lane_build_volume "$1")"
}

byckr_lane_container_user() {
  echo 1001
}

byckr_lane_stage_root() {
  echo "$HOME/Library/Caches/fylo-linux-lane"
}

byckr_lane_log_folder() {
  echo "${LOG_ROOT:-$HOME/Library/Logs/local}/FYLO/linux-lane"
}

byckr_lane_say() {
  echo "=== linux lane $(date +%H:%M:%S): $*" >&2
}

byckr_lane_fail() {
  echo "BYCKR Linux lane failed: $*" >&2
  return 1
}

byckr_lane_colima() {
  zsh -c 'source "$1" && "$2" "$3"' fylo-lane "$(byckr_lane_colima_env)" "$1" "$2"
}

byckr_lane_docker_host() {
  zsh -c 'source "$1" && echo "$DOCKER_HOST"' fylo-lane "$(byckr_lane_colima_env)"
}

byckr_lane_docker_answers() {
  docker info > /dev/null 2>&1
}

byckr_lane_start_colima() {
  local log="$1"
  byckr_lane_docker_answers && return 1
  byckr_lane_say "starting Colima (log $log)"
  byckr_lane_colima colima_start "$log" || { byckr_lane_fail "Colima did not start"; return 2; }
}

byckr_lane_stop_colima() {
  byckr_lane_say "stopping Colima"
  byckr_lane_colima colima_stop "$1"
}

byckr_lane_newest_image() {
  docker images --format '{{.Repository}}:{{.Tag}}' | grep '^tachyon-linux-ci:' | head -1
}

byckr_lane_prepare_volumes() {
  local image="$1" owner="$2"
  docker volume create "$(byckr_lane_test_volume)" > /dev/null || return 1
  docker volume create "$(byckr_lane_build_volume "$owner")" > /dev/null || return 1
  docker run --rm -u 0 -v "$(byckr_lane_test_volume):/data" -v "$(byckr_lane_build_volume "$owner"):/build" "$image" \
    chown "$(byckr_lane_container_user)" /data /build
}

byckr_lane_pack() {
  local stage="$1"
  mkdir -p "$stage" || return 1
  git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf "$stage/src.tar"
}

byckr_lane_container() {
  local image="$1" stage="$2" owner="$3"
  shift 3
  docker run --rm --init --ulimit core=0 -u "$(byckr_lane_container_user)" \
    -e "BYCKR_TEST_OWNER=$owner" -e "CARGO_BUILD_JOBS=${MAC_HEAVY_CORES:-4}" \
    -e "NEXTEST_TEST_THREADS=${MAC_HEAVY_CORES:-4}" \
    -v "$(byckr_lane_test_volume):/data" -v "$(byckr_lane_build_volume "$owner"):/build" -v "$stage:/stage:ro" \
    "$image" bash /stage/inner.sh "$@"
}

byckr_lane_write_inner() {
  cat > "$1/inner.sh" << 'INNER'
set -o pipefail
source /opt/tachyon/ci-env.sh 2> /dev/null
ln -sfn /opt/tachyon/rustup "$HOME/.rustup" 2> /dev/null
rm -rf /build/src && mkdir -p /build/src && tar -m -xf /stage/src.tar -C /build/src || exit 1
cd /build/src || exit 1
export CARGO_TARGET_DIR=/build/target TMPDIR=/build/tmp
mkdir -p "$TMPDIR"
echo "=== linux lane: /data is $(findmnt -n -o SOURCE,FSTYPE --target /data)"
exec bash scripts/ci/test-disk.sh run --mount /data -- "$@"
INNER
}

byckr_lane_run_in() {
  local stage="$1" owner="$2" image="$3"
  shift 3
  [ -n "$image" ] || image="$(byckr_lane_newest_image)"
  [ -n "$image" ] || { byckr_lane_fail "no tachyon-linux-ci image; pass --image"; return 1; }
  byckr_lane_say "image $image, test volume $(byckr_lane_test_volume), build volume $(byckr_lane_build_volume "$owner"), owner $owner"
  byckr_lane_prepare_volumes "$image" "$owner" || { byckr_lane_fail "could not prepare the Docker volumes"; return 1; }
  byckr_lane_pack "$stage" || { byckr_lane_fail "could not pack the worktree"; return 1; }
  byckr_lane_write_inner "$stage"
  byckr_lane_container "$image" "$stage" "$owner" "$@"
}

byckr_lane_run() {
  local owner="$1" image="$2" stage log started status
  shift 2
  stage="$(byckr_lane_stage_root)/$$"
  log="$(byckr_lane_log_folder)/colima-$(date +%Y%m%d-%H%M%S)-$$.log"
  mkdir -p "$(byckr_lane_stage_root)" "$(byckr_lane_log_folder)" || return 1
  DOCKER_HOST="$(byckr_lane_docker_host)" || return 1
  export DOCKER_HOST
  byckr_lane_start_colima "$log"
  started=$?
  [ "$started" -ne 2 ] || return 1
  byckr_lane_run_in "$stage" "$owner" "$image" "$@"
  status=$?
  rm -rf "$stage"
  [ "$started" -ne 0 ] || byckr_lane_stop_colima "$log"
  byckr_lane_say "done rc=$status"
  return "$status"
}

byckr_lane_usage() {
  sed -n '7,9p' "$0" | sed 's/^# \{0,1\}//' >&2
  return 2
}

byckr_lane_main() {
  local owner image=""
  owner="$(byckr_lane_default_owner)"
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --owner) owner="$2"; shift 2 ;;
      --image) image="$2"; shift 2 ;;
      --show-volumes) byckr_lane_show_volumes "$owner"; return ;;
      --) shift; break ;;
      *) byckr_lane_usage; return ;;
    esac
  done
  [ "$#" -gt 0 ] || { byckr_lane_usage; return; }
  byckr_lane_run "$owner" "$image" "$@"
}

byckr_lane_main "$@"
