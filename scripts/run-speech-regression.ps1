$ErrorActionPreference='Stop'
$speechRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $speechRoot
$env:NODE_PATH=Join-Path $speechRoot 'node_modules'
$speechLog=Join-Path $speechRoot '.cache/speech/regression-native-final.log'
& node.exe --test --test-concurrency=2 test/*.test.cjs *> $speechLog
$speechExit=$LASTEXITCODE
Get-Content -LiteralPath $speechLog -Tail 24
exit $speechExit
