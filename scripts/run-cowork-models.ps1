$ErrorActionPreference='Stop'
$coworkRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $coworkRoot
$modelRoot=Join-Path $coworkRoot ('docs/qualification-0.35.0/models-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $modelRoot | Out-Null
$env:INFERINT_COWORK_MODEL_DIR=$modelRoot
$env:INFERINT_PC_FIXTURE_TITLE='Inferint model PC fixture '+[Guid]::NewGuid().ToString('N')
$env:TEMP=Join-Path $coworkRoot '.cache/temp'
$env:TMP=$env:TEMP
$fixture=Start-Process -FilePath (Join-Path $coworkRoot '.cache/cowork/CoworkPcFixture.exe') -ArgumentList ('"'+$env:INFERINT_PC_FIXTURE_TITLE+'"') -WindowStyle Normal -PassThru
try{
 $modelProcess=Start-Process -FilePath (Join-Path $coworkRoot 'node_modules/electron/dist/electron.exe') -ArgumentList @('scripts/qualify-cowork-models.cjs','--use-fake-device-for-media-stream',('--use-file-for-fake-video-capture='+ (Join-Path $coworkRoot '.cache/cowork/webcam.y4m'))) -WorkingDirectory $coworkRoot -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $modelRoot 'stderr.log') -RedirectStandardOutput (Join-Path $modelRoot 'stdout.log')
 if(-not $modelProcess.WaitForExit(420000)){Stop-Process -Id $modelProcess.Id -Force;throw 'Real model qualification timed out'}
 $result=Get-Content (Join-Path $modelRoot 'result.json') -Raw | ConvertFrom-Json
 if(-not $result.passed){Write-Output $result.error;throw 'Real co-work model qualification failed'}
 Set-Content -LiteralPath (Join-Path $coworkRoot '.cache/cowork/latest-models.txt') -Value $modelRoot
 Write-Output ('Real co-work model qualification passed: '+$modelRoot)
}finally{if(-not $fixture.HasExited){Stop-Process -Id $fixture.Id -Force}}
