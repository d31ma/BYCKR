param(
    [string]$Destination
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$pin = Get-Content -Raw -Path (Join-Path $PSScriptRoot 'kwyckr-pin.json') | ConvertFrom-Json

if (-not $Destination) {
    $temporaryRoot = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }
    $Destination = Join-Path $temporaryRoot 'byckr-vendor-bin'
}

$buildRoot = Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName())
New-Item -ItemType Directory -Force -Path $buildRoot | Out-Null
cargo install --locked --git $pin.repository --rev $pin.commit --root $buildRoot --bin kwyckr kwyckr-cli
if ($LASTEXITCODE -ne 0) {
    throw "cargo install of kwyckr from $($pin.repository)@$($pin.commit) failed."
}

New-Item -ItemType Directory -Force -Path $Destination | Out-Null
Move-Item -Force -Path (Join-Path $buildRoot 'bin\kwyckr.exe') -Destination (Join-Path $Destination 'kwyckr.exe')
Remove-Item -Recurse -Force -Path $buildRoot

$env:Path = "$Destination;$env:Path"
if ($env:GITHUB_PATH) {
    Add-Content -Path $env:GITHUB_PATH -Value $Destination
}
$kwyckrVersion = & (Join-Path $Destination 'kwyckr.exe') --version
if ($kwyckrVersion.Trim() -ne $pin.version) {
    throw "kwyckr from $($pin.repository)@$($pin.commit) reports version $kwyckrVersion, expected $($pin.version)."
}
Write-Host "Installed kwyckr $($pin.version) from $($pin.repository)@$($pin.commit)."
