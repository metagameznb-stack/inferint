param([switch]$Source)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$testRoot=Join-Path $taskRoot ('docs/qualification-'+$version+'/long-video-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $testRoot | Out-Null
[System.IO.File]::WriteAllText((Join-Path $testRoot '.isolated-test'),('long-video-'+$version))
$env:INFERINT_DATA_DIR=$testRoot
$env:INFERINT_PACKAGE_TEST_DIR=$testRoot
$env:INFERINT_LONG_VIDEO_FIXTURE=Join-Path $taskRoot '.cache/cowork/long.webm'
$env:TEMP=Join-Path $taskRoot '.cache/temp'
$env:TMP=$env:TEMP
$exe=if($Source){Join-Path $taskRoot 'node_modules/electron/dist/electron.exe'}else{Join-Path $taskRoot ('dist-'+$version+'/win-unpacked/Inferint.exe')}
$arguments=if($Source){@('.','--inferint-self-test','--long-video-release-self-test')}else{@('--inferint-self-test','--long-video-release-self-test')}
$process=Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($testRoot+'.err.log')
Write-Output ('Long video qualification: '+$testRoot)
if(-not $process.WaitForExit(210000)){Stop-Process -Id $process.Id -Force;throw 'Long-video acceptance timed out'}
$receipt=Get-Content (Join-Path $testRoot 'long-video.json') -Raw | ConvertFrom-Json
if(-not $receipt.passed){Write-Output $receipt.error;throw 'Long-video acceptance failed'}
if(-not $Source){Set-Content -LiteralPath (Join-Path $taskRoot ('.cache/release-'+$version+'/latest-long-video-test.txt')) -Value $testRoot}
Write-Output ('Long video passed: '+$testRoot)
