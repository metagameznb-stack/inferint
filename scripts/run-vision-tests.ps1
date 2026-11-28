param([string]$Log='docs/qualification-vision/regression-routing.log')
$ErrorActionPreference='Stop'
$visionRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $visionRoot
$env:TEMP=Join-Path $visionRoot '.cache/vision/test-temp'
$env:TMP=$env:TEMP
$env:NODE_PATH=Join-Path $visionRoot 'node_modules'
New-Item -ItemType Directory -Path $env:TEMP -Force | Out-Null
& node.exe --test --test-concurrency=2 test/*.test.cjs *> $Log
$visionExit=$LASTEXITCODE
Get-Content $Log -Tail 22
exit $visionExit
