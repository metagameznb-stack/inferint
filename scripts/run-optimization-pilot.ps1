$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$pilotRoot = Join-Path (Get-Location) '.cache\optimization-matrix'
$pilotNode = 'C:\Program Files\nodejs\node.exe'
$pilotLock = Join-Path $pilotRoot 'active.lock'
# Queue behind the already-running first-server experiment; never remove its lock.
while (Test-Path -LiteralPath $pilotLock) {
    $pilotOwner = [int](Get-Content -LiteralPath $pilotLock -Raw)
    if (-not (Get-Process -Id $pilotOwner -ErrorAction SilentlyContinue)) { throw 'Interrupted lab lock requires explicit restoration review.' }
    Start-Sleep -Seconds 3
}
& $pilotNode scripts/qualify-optimization-matrix.cjs prepare-ollama
if ($LASTEXITCODE -ne 0) { throw 'Isolated Ollama asset preparation failed.' }
& $pilotNode scripts/qualify-optimization-matrix.cjs run ollama,lmstudio
if ($LASTEXITCODE -ne 0) { throw 'Live runner matrix requires review.' }
& $pilotNode scripts/report-optimization-matrix.cjs
if ($LASTEXITCODE -ne 0) { throw 'Pilot report generation failed.' }
