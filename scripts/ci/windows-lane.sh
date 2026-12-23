#!/usr/bin/env bash
# shellcheck shell=bash
#
# BYCKR's Windows lane on the build Mac (ADR 0033 section 12): runs a
# PowerShell script in the Windows VM (BYCKR_WINDOWS_HOST names its SSH
# host), with BYCKR's NTFS test disk as drive T:.
#
#   MAC_HEAVY_COORDINATOR=fylo mac-heavy --owner <name> --vm=windows -- \
#     scripts/ci/windows-lane.sh [--owner <name>] -- <script.ps1> [<argument>...]
#
# The test disk is one reusable sparse raw image on an external SSD.
# BYCKR_WINDOWS_TEST_DISK is required and names the file, such as
# /Volumes/TestDisk/fylo-test/windows.raw. It is refused on each volume in
# BYCKR_PRODUCTION_VOLUMES (separated by colons). Only testvm
# attaches it, as the VM's second NVMe disk with serial TEST-DISK for this
# boot (TESTVM_TEST_DISK), so the vm-windows lock makes it one boot at a time.
# The Mac never attaches it. Windows formats it NTFS on first use only, when
# the disk has no partitions (scripts/ci/test-disk.ps1 -Action Online).
#
# The script runs in a copy of this worktree's files (tracked and untracked,
# not ignored) through scripts/ci/test-disk.ps1 -Action Run, so
# BYCKR_TEST_ROOT is a job folder on T: that is removed afterwards. Cargo's
# output stays on C:. The lane boots the VM in testvm's ci profile and stops
# it at the end, so the next boot is without the test disk.

set -o pipefail

byckr_win_test_disk() {
  echo "${BYCKR_WINDOWS_TEST_DISK:-}"
}

byckr_win_host() {
  echo "${BYCKR_WINDOWS_HOST:-windows-vm}"
}

byckr_win_letter() {
  echo T
}

byckr_win_remote_folder() {
  echo fylo-lane
}

byckr_win_stage_root() {
  echo "$HOME/Library/Caches/fylo-windows-lane"
}

byckr_win_say() {
  echo "=== windows lane $(date +%H:%M:%S): $*" >&2
}

byckr_win_fail() {
  echo "BYCKR Windows lane failed: $*" >&2
  return 1
}

byckr_win_on_production() {
  local folder="$1/" volume volumes
  IFS=: read -r -a volumes <<< "${BYCKR_PRODUCTION_VOLUMES:-}"
  for volume in "${volumes[@]}"; do
    case "$folder" in "${volume%/}"/*) return 0 ;; esac
  done
  return 1
}

byckr_win_place_problem() {
  if byckr_win_on_production "$1"; then echo "$1 is on a production volume (BYCKR_PRODUCTION_VOLUMES)"; return; fi
  case "$1" in
    "") echo "BYCKR_WINDOWS_TEST_DISK is not set; name the .raw file of the Windows test disk" ;;
    /Volumes/*/fylo-test/*.raw) echo none ;;
    *) echo "$1 is not a .raw file in the fylo-test folder of a volume in /Volumes" ;;
  esac
}

byckr_win_require_disk() {
  local disk="$1" problem
  problem="$(byckr_win_place_problem "$disk")"
  [ "$problem" = none ] || { byckr_win_fail "$problem"; return 1; }
  [ -f "$disk" ] && return 0
  byckr_win_fail "$disk does not exist; make a sparse raw image there first"
}

byckr_win_pack() {
  local stage="$1"
  mkdir -p "$stage" || return 1
  git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf "$stage/src.tar"
}

byckr_win_write_inner() {
  cat > "$1/inner.ps1" << 'INNER'
param([string]$Owner, [string]$Script, [string[]]$Arguments = @())
$ErrorActionPreference = 'Stop'
$lane = Join-Path $env:USERPROFILE 'fylo-lane'
if (Test-Path "$env:USERPROFILE\tachyon-ci\ci-env.ps1") { . "$env:USERPROFILE\tachyon-ci\ci-env.ps1" }
$source = Join-Path $lane 'src'
Remove-Item -Recurse -Force $source -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $source | Out-Null
tar -xf (Join-Path $lane 'src.tar') -C $source
if ($LASTEXITCODE -ne 0) { throw 'could not unpack the worktree' }
Set-Location $source
$env:CARGO_TARGET_DIR = Join-Path $env:USERPROFILE 'tachyon-ci\byckr-lane-target'
$disk = Join-Path $source 'scripts\ci\test-disk.ps1'
& $disk -Action Online -Letter T
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $disk -Action Run -Letter T -Owner $Owner -Script (Join-Path $source $Script) -Arguments $Arguments
exit $LASTEXITCODE
INNER
}

byckr_win_retry() {
  local status
  "$@"
  status=$?
  [ "$status" -eq 255 ] || return "$status"
  byckr_win_say "rc=255 (sshd), one retry in 30 s"
  sleep 30
  "$@"
}

byckr_win_copy() {
  local stage="$1" remote
  remote="$(byckr_win_remote_folder)"
  byckr_win_retry ssh "$(byckr_win_host)" "New-Item -ItemType Directory -Force $remote | Out-Null" || return 1
  byckr_win_retry scp -q "$stage/src.tar" "$stage/inner.ps1" "$stage/run.ps1" "$(byckr_win_host):$remote/"
}

byckr_win_quote() {
  printf "'%s'" "$(printf '%s' "$1" | sed "s/'/''/g")"
}

byckr_win_array() {
  local joined="" argument
  for argument in "$@"; do joined="$joined,$(byckr_win_quote "$argument")"; done
  echo "@(${joined#,})"
}

byckr_win_write_run() {
  local stage="$1" owner="$2" script="$3"
  shift 3
  {
    echo "& (Join-Path \$PSScriptRoot 'inner.ps1') -Owner $(byckr_win_quote "$owner") -Script $(byckr_win_quote "$script") -Arguments $(byckr_win_array "$@")"
    echo "exit \$LASTEXITCODE"
  } > "$stage/run.ps1"
}

byckr_win_remote_command() {
  echo "powershell -NoProfile -ExecutionPolicy Bypass -File $(byckr_win_remote_folder)/run.ps1"
}

byckr_win_boot() {
  local disk="$1"
  testvm profile ci windows || return 1
  byckr_win_say "booting the Windows VM with test disk $disk"
  TESTVM_TEST_DISK="$disk" testvm start windows
}

byckr_win_shutdown() {
  byckr_win_say "stopping the Windows VM"
  testvm stop windows
  testvm profile idle windows
}

byckr_win_run_booted() {
  local stage="$1"
  byckr_win_copy "$stage" || { byckr_win_fail "could not copy the worktree to the Windows VM"; return 1; }
  byckr_win_retry ssh "$(byckr_win_host)" "$(byckr_win_remote_command)"
}

byckr_win_run() {
  local owner="$1" disk stage status
  shift
  disk="$(byckr_win_test_disk)"
  stage="$(byckr_win_stage_root)/$$"
  byckr_win_require_disk "$disk" || return 1
  byckr_win_pack "$stage" || { byckr_win_fail "could not pack the worktree"; return 1; }
  byckr_win_write_inner "$stage"
  byckr_win_write_run "$stage" "$owner" "$@"
  if byckr_win_boot "$disk"; then
    byckr_win_run_booted "$stage"
    status=$?
  else
    status=1
    byckr_win_fail "the Windows VM did not start with the test disk"
  fi
  byckr_win_shutdown
  rm -rf "$stage"
  byckr_win_say "done rc=$status"
  return "$status"
}

byckr_win_usage() {
  sed -n '8,9p' "$0" | sed 's/^# \{0,1\}//' >&2
  return 2
}

byckr_win_main() {
  local owner="${BYCKR_TEST_OWNER:-${MAC_HEAVY_OWNER:-windows-lane}}"
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --owner) owner="$2"; shift 2 ;;
      --) shift; break ;;
      *) byckr_win_usage; return ;;
    esac
  done
  [ "$#" -gt 0 ] || { byckr_win_usage; return; }
  byckr_win_run "$owner" "$@"
}

byckr_win_main "$@"
