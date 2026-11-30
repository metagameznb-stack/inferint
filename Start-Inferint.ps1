param()
$ErrorActionPreference = 'Stop'
$env:INFERINT_DATA_DIR = Join-Path $PSScriptRoot 'desktop-data'
$env:TEMP = Join-Path $PSScriptRoot '.cache\temp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP,$env:INFERINT_DATA_DIR | Out-Null
Start-Process -FilePath (Join-Path $PSScriptRoot 'dist-0.50.0\win-unpacked\Inferint.exe') -WorkingDirectory $PSScriptRoot
