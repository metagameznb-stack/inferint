$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
& node.exe scripts/qualify-vision-routing.cjs
exit $LASTEXITCODE
