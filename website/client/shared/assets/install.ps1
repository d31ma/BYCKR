# BYCKR installer for Windows.
#   irm https://fylo.del.ma/install.ps1 | iex
# Downloads the latest Windows binary from GitHub releases, verifies its
# checksum, and installs it under %LOCALAPPDATA%\Fylo (added to your user PATH)
# as byckr.exe, with a fylo.exe copy for scripts that still call the old name.
# A release from before the rename has only fylo-* assets; then the fylo asset
# is installed under both names.
$ErrorActionPreference = 'Stop'

$repo = 'd31ma/BYCKR'
$legacyRepo = 'd31ma/Fylo'
$baseUrl = if ($env:BYCKR_INSTALL_BASE_URL) { $env:BYCKR_INSTALL_BASE_URL } else { $env:FYLO_INSTALL_BASE_URL }
$base = if ($baseUrl) {
    $baseUrl.TrimEnd('/')
} else {
    "https://github.com/$repo/releases/latest/download"
}
$verifyProvenance = if ($env:BYCKR_VERIFY_PROVENANCE) { $env:BYCKR_VERIFY_PROVENANCE } else { $env:FYLO_VERIFY_PROVENANCE }

$dest = Join-Path $env:LOCALAPPDATA 'Fylo'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
$exe = Join-Path $dest 'byckr.exe'
$legacyExe = Join-Path $dest 'fylo.exe'
$download = Join-Path $dest "byckr-$([Guid]::NewGuid().ToString('N')).download"

try {
    $sums = (Invoke-WebRequest -Uri "$base/SHA256SUMS" -UseBasicParsing).Content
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

    if ($verifyProvenance -eq '1') {
        if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
            throw 'BYCKR_VERIFY_PROVENANCE=1 (or FYLO_VERIFY_PROVENANCE=1) requires GitHub CLI (gh). Aborting.'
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
Copy-Item -LiteralPath $exe -Destination $legacyExe -Force

# Add install dir to the user PATH if it isn't already there.
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike "*$dest*") {
    [Environment]::SetEnvironmentVariable('Path', "$userPath;$dest", 'User')
    Write-Host "Added $dest to your user PATH (restart your terminal to pick it up)."
}

Write-Host "Installed byckr to $exe (and a fylo.exe copy)"
Write-Host "Run 'byckr --help' to get started."
