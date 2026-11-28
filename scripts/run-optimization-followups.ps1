$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$followupRoot = Join-Path (Get-Location) '.cache\optimization-matrix'
$followupNode = 'C:\Program Files\nodejs\node.exe'
$followupLock = Join-Path $followupRoot 'active.lock'
while (Test-Path -LiteralPath $followupLock) {
    $followupOwner = [int](Get-Content -LiteralPath $followupLock -Raw)
    if (-not (Get-Process -Id $followupOwner -ErrorAction SilentlyContinue)) { throw 'Review interrupted matrix restoration before continuing.' }
    Start-Sleep -Seconds 3
}
& $followupNode -e "const r=require('./.cache/optimization-matrix/report.json');const c=r.cells.filter((x,i,a)=>i===a.findLastIndex(y=>y.server===x.server&&y.model===x.model));if(c.length!==9||c.some(x=>x.state!=='completed'))process.exit(1)"
if ($LASTEXITCODE -ne 0) { throw 'The full three-by-three matrix requires review before advanced experiments.' }
& $followupNode scripts/qualify-optimization-matrix.cjs supplemental
if ($LASTEXITCODE -ne 0) { throw 'Supplemental speculation/offload experiments require review.' }
& $followupNode scripts/qualify-optimization-matrix.cjs capacity
if ($LASTEXITCODE -ne 0) { throw 'Context capacity experiments require review.' }
& $followupNode --test test/optimization-experiment-policy.test.cjs test/control.test.cjs test/runner-native-adapters.test.cjs test/runner-adapters.test.cjs
if ($LASTEXITCODE -ne 0) { throw 'Targeted harness regression checks failed.' }
& $followupNode scripts/report-optimization-matrix.cjs
if ($LASTEXITCODE -ne 0) { throw 'Report generation failed.' }
