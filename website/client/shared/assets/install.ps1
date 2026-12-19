# BYCKR installer for Windows.
#   irm https://b.yckr.dev/install.ps1 | iex
# Downloads the latest Windows binary from GitHub releases, verifies its
# checksum, and installs it under %LOCALAPPDATA%\Byckr (added to your user PATH)
# as byckr.exe. A release from before the rename has only fylo-* assets; then
# that asset is downloaded and installed as byckr.exe. The programs and the PATH
# entry that an older installer left in %LOCALAPPDATA%\Fylo are removed.
# Options: & ([scriptblock]::Create((irm https://b.yckr.dev/install.ps1))) -BaseUrl <url> -VerifyProvenance
param(
    [string]$BaseUrl,
    [switch]$VerifyProvenance
)
$ErrorActionPreference = 'Stop'

$repo = 'd31ma/BYCKR'
$legacyRepo = 'd31ma/Fylo'
$base = if ($BaseUrl) {
    $BaseUrl.TrimEnd('/')
} else {
    "https://github.com/$repo/releases/latest/download"
}

$dest = Join-Path $env:LOCALAPPDATA 'Byckr'
$oldDest = Join-Path $env:LOCALAPPDATA 'Fylo'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$exe = Join-Path $dest 'byckr.exe'
$download = Join-Path $dest "byckr-$([Guid]::NewGuid().ToString('N')).download"

try {
    $sums = (Invoke-WebRequest -Uri "$base/SHA256SUMS" -UseBasicParsing).Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::ASCII.GetString($sums) }
    $lines = $sums -split "`n"
    $asset = 'byckr-windows-x64.exe'
    $attestationRepo = $repo
    if (-not ($lines | Where-Object { $_ -match "^[0-9a-fA-F]{64}\s+\*?$([regex]::Escape($asset))\s*$" })) {
        $asset = 'fylo-windows-x64.exe'
        $attestationRepo = $legacyRepo
    }

    Write-Host "Downloading $asset..."
    Invoke-WebRequest -Uri "$base/$asset" -OutFile $download
    $escapedAsset = [regex]::Escape($asset)
    $line = $lines |
        Where-Object { $_ -match "^[0-9a-fA-F]{64}\s+\*?$escapedAsset\s*$" } |
        Select-Object -First 1
    if (-not $line) {
        throw "Checksum metadata does not contain $asset. Aborting."
    }

    $expected = ($line.Trim() -split '\s+')[0].ToLowerInvariant()
    $actual = (Get-FileHash -Algorithm SHA256 $download).Hash.ToLowerInvariant()
    if ($expected -ne $actual) {
        throw "Checksum mismatch for $asset. Aborting."
    }

    if ($VerifyProvenance) {
        if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
            throw '-VerifyProvenance requires GitHub CLI (gh). Aborting.'
        }
        Write-Host 'Verifying signed GitHub artifact provenance...'
        & gh attestation verify $download --repo $attestationRepo
        if ($LASTEXITCODE -ne 0) {
            throw "Artifact provenance verification failed for $asset. Aborting."
        }
    }

    Move-Item -LiteralPath $download -Destination $exe -Force
} finally {
    if (Test-Path -LiteralPath $download) {
        Remove-Item -LiteralPath $download -Force
    }
}

if (-not (Test-Path -LiteralPath $exe -PathType Leaf) -or (Get-Item -LiteralPath $exe).Length -eq 0) {
    throw "BYCKR executable was not installed. Aborting."
}

# Put the install dir on the user PATH and take the old one off it.
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
$entries = @($userPath -split ';' | Where-Object { $_ -and $_.TrimEnd('\') -ne $oldDest })
if ($entries -notcontains $dest) {
    $entries += $dest
    Write-Host "Added $dest to your user PATH (restart your terminal to pick it up)."
}
$newPath = $entries -join ';'
if ($newPath -ne $userPath) {
    [Environment]::SetEnvironmentVariable('Path', $newPath, 'User')
}

# Remove only the two programs the older installer wrote, then the folder if it is empty.
foreach ($name in 'fylo.exe', 'byckr.exe') {
    $oldExe = Join-Path $oldDest $name
    if (Test-Path -LiteralPath $oldExe) {
        Remove-Item -LiteralPath $oldExe -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path -LiteralPath $oldExe) {
        Write-Warning "Could not remove $oldExe. Close the programs that use it, then delete it."
    }
}
if ((Test-Path -LiteralPath $oldDest) -and -not (Get-ChildItem -LiteralPath $oldDest -Force)) {
    Remove-Item -LiteralPath $oldDest -Force
}

Write-Host "Installed byckr to $exe"
Write-Host "Run 'byckr --help' to get started."
