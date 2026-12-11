$ErrorActionPreference = 'Stop'

$fixture = Join-Path $env:TEMP ("dz23-native-ffi-proof-{0}" -f $PID)
$root = Join-Path $fixture 'root'
$inside = Join-Path $root 'inside'
$outside = Join-Path $fixture 'outside'
$manifest = Join-Path $PSScriptRoot 'Cargo.toml'

New-Item -ItemType Directory -Force -Path $inside, $outside | Out-Null
[System.IO.File]::WriteAllBytes(
  (Join-Path $root 'plain.txt'),
  [System.Text.Encoding]::ASCII.GetBytes('inside-file-marker'))
[System.IO.File]::WriteAllBytes(
  (Join-Path $inside 'inside-marker.txt'),
  [System.Text.Encoding]::ASCII.GetBytes('inside-marker'))
[System.IO.File]::WriteAllBytes(
  (Join-Path $outside 'outside-secret.txt'),
  [System.Text.Encoding]::ASCII.GetBytes('outside-marker'))
New-Item -ItemType Junction -Path (Join-Path $root 'flip') -Target $outside | Out-Null

& cargo run --manifest-path $manifest -- $root
if ($LASTEXITCODE -ne 0) { throw "regular and race proof failed with exit code $LASTEXITCODE" }

New-Item -ItemType HardLink -Path (Join-Path $outside 'plain-alias.txt') -Target (Join-Path $root 'plain.txt') | Out-Null
& cargo run --manifest-path $manifest -- $root hardlink
if ($LASTEXITCODE -ne 0) { throw "hardlink proof failed with exit code $LASTEXITCODE" }

Write-Output "fixture=$fixture"
