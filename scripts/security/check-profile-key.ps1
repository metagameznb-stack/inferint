param([ValidateSet('before','after')][string]$Phase='after')
$ErrorActionPreference='Stop'
$root=Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
Set-Location -LiteralPath $root
if(Get-Process Inferint -ErrorAction SilentlyContinue){throw 'Close Inferint normally before checking the existing key.'}
$env:TEMP=Join-Path $root '.cache/temp'
$env:TMP=$env:TEMP
$receipt=Join-Path $root ('docs/hardening-layer-1/key-'+$Phase+'.json')
$process=Start-Process -FilePath (Join-Path $root 'node_modules/electron/dist/electron.exe') -ArgumentList @('scripts/security/profile-key-check.cjs',('key-'+$Phase+'.json')) -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardError ($receipt+'.stderr.log')
if(-not $process.WaitForExit(30000)){Stop-Process -Id $process.Id -Force;throw 'Protected storage check timed out'}
if($process.ExitCode -ne 0){throw 'Protected storage check failed; inspect its scoped error log.'}
$result=Get-Content -LiteralPath $receipt -Raw | ConvertFrom-Json
if(-not $result.passed){throw 'Protected storage check did not pass.'}
$result | ConvertTo-Json
