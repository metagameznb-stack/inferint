param([switch]$Source)
$ErrorActionPreference='Stop'
$coworkRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $coworkRoot
$coworkVersion=(Get-Content package.json -Raw | ConvertFrom-Json).version
$coworkTest=Join-Path $coworkRoot ('docs/qualification-'+$coworkVersion+'/cowork-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $coworkTest | Out-Null
[System.IO.File]::WriteAllText((Join-Path $coworkTest '.isolated-test'),('cowork-release-'+$coworkVersion))
$env:INFERINT_DATA_DIR=$coworkTest
$env:INFERINT_PACKAGE_TEST_DIR=$coworkTest
$env:INFERINT_PC_FIXTURE_TITLE='Inferint PC qualification '+[Guid]::NewGuid().ToString('N')
$env:INFERINT_COWORK_FIXTURE=Join-Path $coworkRoot '.cache/cowork/fixture.webm'
$env:TEMP=Join-Path $coworkRoot '.cache/temp'
$env:TMP=$env:TEMP
$fixture=Start-Process -FilePath (Join-Path $coworkRoot '.cache/cowork/CoworkPcFixture.exe') -ArgumentList ('"'+$env:INFERINT_PC_FIXTURE_TITLE+'"') -WindowStyle Normal -PassThru
try{
 $exe=if($Source){Join-Path $coworkRoot 'node_modules/electron/dist/electron.exe'}else{Join-Path $coworkRoot ('dist-'+$coworkVersion+'/win-unpacked/Inferint.exe')}
 $arguments=if($Source){@('.','--inferint-self-test','--cowork-release-self-test')}else{@('--inferint-self-test','--cowork-release-self-test')}
 $arguments+=@('--use-fake-device-for-media-stream',('--use-file-for-fake-video-capture='+ (Join-Path $coworkRoot '.cache/cowork/webcam.y4m')),('--use-file-for-fake-audio-capture='+ (Join-Path $coworkRoot '.cache/speech/jfk.wav')))
 $process=Start-Process -FilePath $exe -ArgumentList $arguments -WorkingDirectory $coworkRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($coworkTest+'.err.log')
 Write-Output ('Co-work qualification: '+$coworkTest)
 if(-not $process.WaitForExit(300000)){Stop-Process -Id $process.Id -Force;throw 'Co-work acceptance timed out'}
 $receipt=Get-Content (Join-Path $coworkTest 'cowork-release.json') -Raw | ConvertFrom-Json
 if(-not $receipt.passed){Write-Output $receipt.error;throw 'Co-work acceptance failed'}
 if(($receipt.pcIdentity -split ':')[1] -ne [string]$fixture.Id){throw 'PC qualification targeted the wrong process'}
 if(-not $Source){Set-Content -LiteralPath (Join-Path $coworkRoot ('.cache/release-'+$coworkVersion+'/latest-cowork-test.txt')) -Value $coworkTest}
 Write-Output ('Co-work acceptance passed: '+$coworkTest)
}finally{if(-not $fixture.HasExited){Stop-Process -Id $fixture.Id -Force}}
