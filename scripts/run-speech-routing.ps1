$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
& node.exe scripts/qualify-speech-routing.cjs
exit $LASTEXITCODE
