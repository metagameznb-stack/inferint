param([switch]$Source)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$testRoot=Join-Path $taskRoot ('docs/qualification-'+$version+'/motion-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $testRoot | Out-Null
[System.IO.File]::WriteAllText((Join-Path $testRoot '.isolated-test'),('motion-'+$version))
$env:INFERINT_DATA_DIR=$testRoot
$env:INFERINT_PACKAGE_TEST_DIR=$testRoot
$env:INFERINT_MOTION_FIXTURE=Join-Path $taskRoot '.cache/motion-fixtures/dogs.webm'
$env:TEMP=Join-Path $taskRoot '.cache/temp'
$env:TMP=$env:TEMP
$exe=if($Source){Join-Path $taskRoot 'node_modules/electron/dist/electron.exe'}else{Join-Path $taskRoot ('dist-'+$version+'/win-unpacked/Inferint.exe')}
$arguments=if($Source){@('.','--inferint-self-test','--motion-release-self-test')}else{@('--inferint-self-test','--motion-release-self-test')}
$process=Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($testRoot+'.err.log')
Write-Output ('Motion qualification: '+$testRoot)
if(-not $process.WaitForExit(180000)){Stop-Process -Id $process.Id -Force;throw 'Motion acceptance timed out'}
$receipt=Get-Content (Join-Path $testRoot 'motion.json') -Raw | ConvertFrom-Json
if(-not $receipt.passed){Write-Output $receipt.error;throw 'Motion acceptance failed'}
if(-not $Source){Set-Content -LiteralPath (Join-Path $taskRoot ('.cache/release-'+$version+'/latest-motion-test.txt')) -Value $testRoot}
Write-Output ('Motion passed: '+$testRoot)
