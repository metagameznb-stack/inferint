$ErrorActionPreference='Stop'
$taskRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
New-Item -ItemType Directory -Force .cache/motion-test | Out-Null
$env:TEMP=Join-Path $taskRoot '.cache/temp'
$env:TMP=$env:TEMP
$process=Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'test/motion-native.cjs' -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardError '.cache/motion-test/err.log' -RedirectStandardOutput '.cache/motion-test/out.log'
if(-not $process.WaitForExit(180000)){Stop-Process -Id $process.Id -Force;throw 'Motion native acceptance timed out'}
$receipt=Get-Content .cache/motion-test/result.json -Raw | ConvertFrom-Json
if(-not $receipt.passed){Write-Output $receipt.error;throw 'Motion native acceptance failed'}
Write-Output ('Actual detector passed in '+[math]::Round($receipt.elapsedMs/1000,2)+' seconds')
