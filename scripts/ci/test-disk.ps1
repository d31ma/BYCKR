# BYCKR test disks (ADR 0033 section 12) for Windows. Windows PowerShell 5.1 or later.
#
#   test-disk.ps1 -Action Make -Folder D:\fylo-test -Letter T [-SizeGiB 8]
#   test-disk.ps1 -Action Online -Serial TEST-DISK -Letter T
#   test-disk.ps1 -Action Run -Letter T [-Owner <name>] -Script <file.ps1> [-Arguments <a>,<b>]
#   test-disk.ps1 -Action Detach -Folder D:\fylo-test [-Delete]
#   test-disk.ps1 -Action Status -Letter T
#
# Make: creates a sparse (dynamically expanding) VHDX in -Folder, which must be
# on a disk other than the Windows disk (GitHub runners: D:), attaches it,
# formats it NTFS and gives it drive letter -Letter. Laptops and GitHub runners.
#
# Online: windows-vm's test disk, attached by Platform's testvm as a second
# disk. Finds the disk whose serial number starts with -Serial (QEMU reports
# TEST-DISK as "TEST-DISK _00000001.") (or, for a USB test disk, the only
# USB disk), brings it online and writable, and on first use only (a disk with
# no partitions) formats it NTFS. It never touches the boot or system disk, and
# never formats a disk that already has partitions.
#
# Run: runs one job with BYCKR_TEST_ROOT=<letter>:\roots\<owner>-<host>-<pid>,
# after a write probe, a 1 GiB free check and a sweep of job folders older than
# 24 hours whose process is gone. The folder is removed on every exit path.
#
# On failure it prints "BYCKR test disk not ready: <reason>" and exits 1.

param(
  [Parameter(Mandatory = $true)][ValidateSet('Make', 'Online', 'Run', 'Detach', 'Status')][string]$Action,
  [string]$Folder = '',
  [string]$Letter = 'T',
  [string]$Serial = 'TEST-DISK',
  [string]$Owner = '',
  [string]$Script = '',
  [string[]]$Arguments = @(),
  [int]$SizeGiB = 8,
  [switch]$Delete
)

$ErrorActionPreference = 'Stop'

class ByckrTestDisk {
  static [string] $ImageName = 'fylo-test-disk.vhdx'
  static [string] $VolumeLabel = 'FYLOTEST'
  static [long] $MinimumFreeBytes = 1GB
  static [int] $StaleMinutes = 1440

  static [void] Say([string]$text) {
    [Console]::Error.WriteLine("=== byckr test disk $(Get-Date -Format 'HH:mm:ss'): $text")
  }

  static [void] Fail([string]$reason) {
    throw "BYCKR test disk not ready: $reason"
  }

  static [string] Drive([string]$letter) {
    return $letter.TrimEnd(':') + ':\'
  }

  static [int] DiskNumberOf([string]$path) {
    $letter = (Resolve-Path -LiteralPath $path).Drive.Name
    return (Get-Partition -DriveLetter $letter | Get-Disk).Number
  }

  static [void] RequireDataDisk([string]$folder) {
    $windows = [ByckrTestDisk]::DiskNumberOf($env:SystemDrive + '\')
    $here = [ByckrTestDisk]::DiskNumberOf($folder)
    if ($windows -eq $here) {
      [ByckrTestDisk]::Fail("the image folder $folder must be on a disk that is not the Windows disk (disk $windows)")
    }
  }

  static [string] ImagePath([string]$folder) {
    return Join-Path $folder ([ByckrTestDisk]::ImageName)
  }

  static [void] CreateImage([string]$image, [int]$sizeGiB) {
    [ByckrTestDisk]::Say("creating $image (dynamically expanding VHDX, $sizeGiB GiB maximum)")
    $script = Join-Path $env:TEMP "fylo-test-disk-$([ByckrTestDisk]::ProcessId()).txt"
    Set-Content -LiteralPath $script -Encoding ASCII -Value "create vdisk file=`"$image`" maximum=$($sizeGiB * 1024) type=expandable"
    diskpart /s $script | Out-Host
    $status = $global:LASTEXITCODE
    Remove-Item -LiteralPath $script -Force
    if ($status -ne 0) { [ByckrTestDisk]::Fail("diskpart could not create $image") }
  }

  static [object] AttachImage([string]$image) {
    [ByckrTestDisk]::Say("attaching $image")
    $attached = Get-DiskImage -ImagePath $image
    if (-not $attached.Attached) { $attached = Mount-DiskImage -ImagePath $image -NoDriveLetter -PassThru }
    return ($attached | Get-Disk)
  }

  static [void] RequireNotWindowsDisk([object]$disk) {
    if ($disk.IsBoot -or $disk.IsSystem) { [ByckrTestDisk]::Fail("disk $($disk.Number) is the boot or system disk") }
  }

  static [void] MakeWritable([object]$disk) {
    if ($disk.IsOffline) { Set-Disk -Number $disk.Number -IsOffline $false }
    if ($disk.IsReadOnly) { Set-Disk -Number $disk.Number -IsReadOnly $false }
  }

  static [void] FormatIfNew([object]$disk, [string]$letter) {
    $fresh = Get-Disk -Number $disk.Number
    if ($fresh.PartitionStyle -ne 'RAW') { return }
    [ByckrTestDisk]::Say("disk $($disk.Number) is new: GPT, one NTFS partition, label $([ByckrTestDisk]::VolumeLabel)")
    Initialize-Disk -Number $disk.Number -PartitionStyle GPT
    $partition = New-Partition -DiskNumber $disk.Number -UseMaximumSize -DriveLetter $letter.TrimEnd(':')
    Format-Volume -Partition $partition -FileSystem NTFS -NewFileSystemLabel ([ByckrTestDisk]::VolumeLabel) -Confirm:$false | Out-Null
  }

  static [object] DataPartition([object]$disk) {
    $partitions = @(Get-Partition -DiskNumber $disk.Number | Where-Object { $_.Type -eq 'Basic' -or $_.Type -eq 'IFS' })
    if ($partitions.Count -ne 1) { [ByckrTestDisk]::Fail("disk $($disk.Number) has $($partitions.Count) data partitions; one is expected") }
    return $partitions[0]
  }

  static [void] AssignLetter([object]$disk, [string]$letter) {
    $partition = [ByckrTestDisk]::DataPartition($disk)
    $wanted = $letter.TrimEnd(':')
    if ($partition.DriveLetter -eq $wanted) { return }
    $used = Get-Volume -DriveLetter $wanted -ErrorAction SilentlyContinue
    if ($used) { [ByckrTestDisk]::Fail("drive letter $wanted is already used by another volume") }
    Set-Partition -DiskNumber $disk.Number -PartitionNumber $partition.PartitionNumber -NewDriveLetter $wanted
  }

  static [void] Prepare([object]$disk, [string]$letter) {
    [ByckrTestDisk]::RequireNotWindowsDisk($disk)
    [ByckrTestDisk]::MakeWritable($disk)
    [ByckrTestDisk]::FormatIfNew($disk, $letter)
    [ByckrTestDisk]::AssignLetter($disk, $letter)
    [ByckrTestDisk]::RequireWritable($letter)
  }

  static [void] Make([string]$folder, [string]$letter, [int]$sizeGiB) {
    New-Item -ItemType Directory -Force -Path $folder | Out-Null
    [ByckrTestDisk]::RequireDataDisk($folder)
    $image = [ByckrTestDisk]::ImagePath($folder)
    if (-not (Test-Path -LiteralPath $image)) { [ByckrTestDisk]::CreateImage($image, $sizeGiB) }
    [ByckrTestDisk]::Prepare([ByckrTestDisk]::AttachImage($image), $letter)
    [ByckrTestDisk]::Publish($letter)
  }

  static [object] FindBySerial([string]$serial) {
    return @(Get-Disk | Where-Object { $_.SerialNumber -and $_.SerialNumber.Trim().StartsWith($serial) })
  }

  static [object] FindUsb() {
    return @(Get-Disk | Where-Object { $_.BusType -eq 'USB' -and -not $_.IsBoot -and -not $_.IsSystem })
  }

  static [object] FindTestDisk([string]$serial) {
    $found = [ByckrTestDisk]::FindBySerial($serial)
    if ($found.Count -eq 0) { $found = [ByckrTestDisk]::FindUsb() }
    if ($found.Count -ne 1) { [ByckrTestDisk]::Fail("found $($found.Count) disks with serial $serial (or USB disks); exactly one is expected") }
    return $found[0]
  }

  static [void] Online([string]$serial, [string]$letter) {
    $disk = [ByckrTestDisk]::FindTestDisk($serial)
    [ByckrTestDisk]::Say("test disk is disk $($disk.Number) ($($disk.BusType), $([math]::Round($disk.Size / 1GB, 1)) GiB, serial $($disk.SerialNumber))")
    [ByckrTestDisk]::Prepare($disk, $letter)
    [ByckrTestDisk]::Publish($letter)
  }

  static [void] Publish([string]$letter) {
    $drive = [ByckrTestDisk]::Drive($letter)
    Write-Output "test disk: $drive"
  }

  static [void] RequireWritable([string]$letter) {
    $probe = Join-Path ([ByckrTestDisk]::Drive($letter)) ".fylo-write-probe-$([ByckrTestDisk]::ProcessId())"
    try {
      Set-Content -LiteralPath $probe -Value 'probe'
      Remove-Item -LiteralPath $probe -Force
    } catch {
      [ByckrTestDisk]::Fail("$([ByckrTestDisk]::Drive($letter)) is not writable: $($_.Exception.Message)")
    }
  }

  static [void] RequireSpace([string]$letter) {
    $volume = Get-Volume -DriveLetter $letter.TrimEnd(':')
    if ($volume.SizeRemaining -lt [ByckrTestDisk]::MinimumFreeBytes) {
      [ByckrTestDisk]::Fail("only $($volume.SizeRemaining) bytes free on $([ByckrTestDisk]::Drive($letter)) (1 GiB needed)")
    }
  }

  static [void] RequireVolume([string]$letter) {
    $volume = Get-Volume -DriveLetter $letter.TrimEnd(':') -ErrorAction SilentlyContinue
    if (-not $volume) { [ByckrTestDisk]::Fail("no volume has drive letter $letter") }
    if ($letter.TrimEnd(':') -eq $env:SystemDrive.TrimEnd(':')) { [ByckrTestDisk]::Fail("$letter is the Windows drive") }
  }

  static [int] ProcessId() {
    return [System.Diagnostics.Process]::GetCurrentProcess().Id
  }

  static [string] HostName() {
    return ($env:COMPUTERNAME -replace '[^A-Za-z0-9]', '')
  }

  static [bool] JobAlive([System.IO.DirectoryInfo]$folder) {
    $parts = $folder.Name.Split('-')
    $jobPid = 0
    $sameHost = $parts.Count -ge 3 -and $parts[-2] -eq [ByckrTestDisk]::HostName()
    if (-not $sameHost) { return $folder.LastWriteTime -gt (Get-Date).AddMinutes(-[ByckrTestDisk]::StaleMinutes) }
    if (-not [int]::TryParse($parts[-1], [ref]$jobPid)) { return $false }
    return [bool](Get-Process -Id $jobPid -ErrorAction SilentlyContinue)
  }

  static [void] Sweep([string]$roots) {
    if (-not (Test-Path -LiteralPath $roots)) { return }
    $limit = (Get-Date).AddMinutes(-[ByckrTestDisk]::StaleMinutes)
    foreach ($folder in @(Get-ChildItem -LiteralPath $roots -Directory | Where-Object { $_.LastWriteTime -lt $limit })) {
      if ([ByckrTestDisk]::JobAlive($folder)) { continue }
      [ByckrTestDisk]::Say("removing the leftover job folder $($folder.FullName)")
      Remove-Item -LiteralPath $folder.FullName -Recurse -Force
    }
  }

  static [string] CleanOwner([string]$owner) {
    $clean = $owner -replace '[^A-Za-z0-9-]', '-'
    if (-not $clean) { return 'job' }
    return $clean
  }

  static [int] Run([string]$letter, [string]$owner, [string]$script, [string[]]$arguments) {
    if (-not (Test-Path -LiteralPath $script)) { [ByckrTestDisk]::Fail("no script at $script") }
    [ByckrTestDisk]::RequireVolume($letter)
    [ByckrTestDisk]::RequireWritable($letter)
    [ByckrTestDisk]::RequireSpace($letter)
    $roots = Join-Path ([ByckrTestDisk]::Drive($letter)) 'roots'
    [ByckrTestDisk]::Sweep($roots)
    $job = Join-Path $roots "$([ByckrTestDisk]::CleanOwner($owner))-$([ByckrTestDisk]::HostName())-$([ByckrTestDisk]::ProcessId())"
    New-Item -ItemType Directory -Force -Path $job | Out-Null
    [ByckrTestDisk]::Say("BYCKR_TEST_ROOT=$job")
    $env:BYCKR_TEST_ROOT = $job
    try {
      $global:LASTEXITCODE = 0
      & $script @arguments | Out-Host
      return [ByckrTestDisk]::ExitCode()
    } finally {
      Remove-Item -LiteralPath $job -Recurse -Force -ErrorAction SilentlyContinue
      [ByckrTestDisk]::Say("removed $job")
    }
  }

  static [int] ExitCode() {
    if ($global:LASTEXITCODE) { return $global:LASTEXITCODE }
    return 0
  }

  static [void] Detach([string]$folder, [bool]$delete) {
    $image = [ByckrTestDisk]::ImagePath($folder)
    if (-not (Test-Path -LiteralPath $image)) { [ByckrTestDisk]::Say("no image at $image"); return }
    [ByckrTestDisk]::Say("detaching $image")
    Dismount-DiskImage -ImagePath $image | Out-Null
    if (-not $delete) { return }
    [ByckrTestDisk]::Say("deleting $image")
    Remove-Item -LiteralPath $image -Force
  }

  static [void] Status([string]$letter) {
    [ByckrTestDisk]::RequireVolume($letter)
    Get-Volume -DriveLetter $letter.TrimEnd(':') | Format-Table DriveLetter, FileSystemLabel, FileSystem, Size, SizeRemaining | Out-Host
  }
}

function Get-ByckrOwner([string]$given) {
  if ($given) { return $given }
  if ($env:BYCKR_TEST_OWNER) { return $env:BYCKR_TEST_OWNER }
  return 'job'
}

try {
  switch ($Action) {
    'Make' { [ByckrTestDisk]::Make($Folder, $Letter, $SizeGiB) }
    'Online' { [ByckrTestDisk]::Online($Serial, $Letter) }
    'Run' { exit [ByckrTestDisk]::Run($Letter, (Get-ByckrOwner $Owner), $Script, $Arguments) }
    'Detach' { [ByckrTestDisk]::Detach($Folder, [bool]$Delete) }
    'Status' { [ByckrTestDisk]::Status($Letter) }
  }
  exit 0
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
