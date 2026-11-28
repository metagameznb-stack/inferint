$ErrorActionPreference='Stop'
$speechRoot=Split-Path -Parent $PSScriptRoot
$speechRun=Join-Path $speechRoot ('docs/qualification-speech/app-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
$env:INFERINT_SPEECH_APP_DIR=$speechRun
$speechProcess=Start-Process -FilePath (Join-Path $speechRoot 'node_modules/electron/dist/electron.exe') -ArgumentList 'test/speech-app.cjs' -WorkingDirectory $speechRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($speechRun+'.err.log')
Write-Output ('Speech test PID: '+$speechProcess.Id)
if(-not $speechProcess.WaitForExit(210000)){Stop-Process -Id $speechProcess.Id -Force;throw 'Speech desktop test timed out'}
if(Test-Path -LiteralPath (Join-Path $speechRun 'error.txt')){Get-Content -LiteralPath (Join-Path $speechRun 'error.txt');exit 1}
$speechResult=Join-Path $speechRun 'result.json'
if(-not(Test-Path -LiteralPath $speechResult)){Get-Content -LiteralPath ($speechRun+'.err.log') -Tail 20;throw 'Speech desktop test exited without a result'}
$speechReport=Get-Content -LiteralPath $speechResult -Raw -Encoding UTF8 | ConvertFrom-Json
if($speechReport.passed -ne $true){throw 'Speech desktop test did not pass'}
Start-Sleep -Milliseconds 1000
$speechPids=@($speechReport.models.recognizer.pid,$speechReport.models.recognizer.supervisorPid,$speechReport.models.synthesizer.pid) | Where-Object {$_}
foreach($speechPid in $speechPids){if(Get-Process -Id $speechPid -ErrorAction SilentlyContinue){throw ('Speech worker survived application exit: '+$speechPid)}}
$speechReport | Add-Member -NotePropertyName workersGoneAfterQuit -NotePropertyValue $true -Force
$speechReport | ConvertTo-Json -Depth 20 | Set-Content -LiteralPath $speechResult -Encoding UTF8
Set-Content -LiteralPath (Join-Path $speechRoot '.cache/speech/latest-app.txt') -Value $speechRun
Write-Output ('Speech desktop passed: '+$speechRun)
Write-Output ('Finish to draft: '+$speechReport.finishButtonToDraftMs+' ms; import, revocation and crash cleanup passed.')
