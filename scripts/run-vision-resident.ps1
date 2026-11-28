$ErrorActionPreference='Stop'
$visionRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $visionRoot
& node.exe scripts/qualify-vision-resident.cjs
exit $LASTEXITCODE
