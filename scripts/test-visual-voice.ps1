param([switch]$Source)
$ErrorActionPreference='Stop'
$taskRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$testRoot=Join-Path $taskRoot ('docs/qualification-'+$version+'/visual-voice-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $testRoot | Out-Null
[System.IO.File]::WriteAllText((Join-Path $testRoot '.isolated-test'),('visual-voice-'+$version))
$env:INFERINT_DATA_DIR=$testRoot
$env:INFERINT_PACKAGE_TEST_DIR=$testRoot
$env:INFERINT_PC_FIXTURE_TITLE='Inferint visual voice fixture '+[Guid]::NewGuid().ToString('N')
$env:TEMP=Join-Path $taskRoot '.cache/temp'
$env:TMP=$env:TEMP
# This visible fixture is the interactive PC capture target. The app and model workers stay hidden.
$fixture=Start-Process -FilePath (Join-Path $taskRoot '.cache/cowork/CoworkPcFixture.exe') -ArgumentList ('"'+$env:INFERINT_PC_FIXTURE_TITLE+'"') -WindowStyle Normal -PassThru
try{
 $exe=if($Source){Join-Path $taskRoot 'node_modules/electron/dist/electron.exe'}else{Join-Path $taskRoot ('dist-'+$version+'/win-unpacked/Inferint.exe')}
 $arguments=if($Source){@('.','--inferint-self-test','--visual-voice-release-self-test')}else{@('--inferint-self-test','--visual-voice-release-self-test')}
 $arguments+=@('--use-fake-device-for-media-stream',('--use-file-for-fake-video-capture='+ (Join-Path $taskRoot '.cache/cowork/webcam.y4m')),('--use-file-for-fake-audio-capture='+ (Join-Path $taskRoot '.cache/speech/jfk.wav')))
 $process=Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($testRoot+'.err.log')
 Write-Output ('Visual voice qualification: '+$testRoot)
 if(-not $process.WaitForExit(240000)){Stop-Process -Id $process.Id -Force;throw 'Visual voice acceptance timed out'}
 $receipt=Get-Content (Join-Path $testRoot 'visual-voice.json') -Raw | ConvertFrom-Json
 if(-not $receipt.passed){Write-Output $receipt.error;throw 'Visual voice acceptance failed'}
 if(-not $Source){Set-Content -LiteralPath (Join-Path $taskRoot ('.cache/release-'+$version+'/latest-visual-voice-test.txt')) -Value $testRoot}
 Write-Output ('Visual voice passed: '+$testRoot)
}finally{if(-not $fixture.HasExited){Stop-Process -Id $fixture.Id -Force}}
