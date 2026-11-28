$ErrorActionPreference='Stop'
$visionRoot=Split-Path -Parent $PSScriptRoot
$visionRun=Join-Path $visionRoot ('docs/qualification-vision/app-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$env:INFERINT_VISION_APP_DIR=$visionRun
$visionProcess=Start-Process -FilePath (Join-Path $visionRoot 'node_modules/electron/dist/electron.exe') -ArgumentList 'test/vision-app.cjs' -WorkingDirectory $visionRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($visionRun+'.err.log')
Write-Output ('Vision test PID: '+$visionProcess.Id)
if(-not $visionProcess.WaitForExit(210000)){Stop-Process -Id $visionProcess.Id -Force;throw 'Vision desktop test timed out'}
if(Test-Path -LiteralPath (Join-Path $visionRun 'error.txt')){Get-Content -LiteralPath (Join-Path $visionRun 'error.txt');exit 1}
$visionResult=Join-Path $visionRun 'result.json'
if(-not(Test-Path -LiteralPath $visionResult)){Get-Content -LiteralPath ($visionRun+'.err.log') -Tail 20;throw 'Vision desktop exited without a result'}
$visionReport=Get-Content -LiteralPath $visionResult -Raw -Encoding UTF8 | ConvertFrom-Json
if($visionReport.passed -ne $true){throw 'Vision desktop did not pass'}
Start-Sleep -Milliseconds 1200
foreach($visionPid in @($visionReport.quitWorker.worker.pid,$visionReport.quitWorker.worker.supervisorPid)){if($visionPid -and (Get-Process -Id $visionPid -ErrorAction SilentlyContinue)){throw ('Vision worker survived exit: '+$visionPid)}}
$visionReport | Add-Member -NotePropertyName workersGoneAfterQuit -NotePropertyValue $true -Force
$visionReport | ConvertTo-Json -Depth 30 | Set-Content -LiteralPath $visionResult -Encoding UTF8
Set-Content -LiteralPath (Join-Path $visionRoot '.cache/vision/latest-app.txt') -Value $visionRun
Write-Output ('Vision desktop passed: '+$visionRun)
