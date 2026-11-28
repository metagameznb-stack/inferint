$ErrorActionPreference='Stop'
$releaseRoot=(Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
Set-Location -LiteralPath $releaseRoot
if($releaseRoot -ne 'E:\agent\inferint'){throw 'Unexpected application workspace'}
$oldExe=(Resolve-Path -LiteralPath (Join-Path $releaseRoot 'dist-0.34.0/win-unpacked/Inferint.exe')).Path
$newExe=(Resolve-Path -LiteralPath (Join-Path $releaseRoot 'dist-0.35.0/win-unpacked/Inferint.exe')).Path
$proof=Get-Content 'docs/qualification-0.35.0/package-integrity.json' -Raw | ConvertFrom-Json
$assets=Get-Content 'docs/qualification-0.35.0/resource-integrity.json' -Raw | ConvertFrom-Json
$testDir=(Get-Content '.cache/release-0.35.0/latest-test.txt' -Raw).Trim()
if(-not $testDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/packaged-').Replace('/','\'))){throw 'Unexpected packaged acceptance path'}
$test=Get-Content (Join-Path $testDir 'vision-release.json') -Raw | ConvertFrom-Json
$tests=Get-Content 'docs/qualification-0.35.0/tests-final.log' -Raw
$coworkDir=(Get-Content '.cache/release-0.35.0/latest-cowork-test.txt' -Raw).Trim()
if(-not $coworkDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/cowork-').Replace('/','\'))){throw 'Unexpected co-work acceptance path'}
$cowork=Get-Content (Join-Path $coworkDir 'cowork-release.json') -Raw | ConvertFrom-Json
$formats=Get-Content 'docs/qualification-0.35.0/media-formats.json' -Raw | ConvertFrom-Json
$modelsDir=(Get-Content '.cache/cowork/latest-models.txt' -Raw).Trim()
if(-not $modelsDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/models-').Replace('/','\'))){throw 'Unexpected real-model qualification path'}
$models=Get-Content (Join-Path $modelsDir 'result.json') -Raw | ConvertFrom-Json
$longDir=(Get-Content '.cache/release-0.35.0/latest-long-video-test.txt' -Raw).Trim()
if(-not $longDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/long-video-').Replace('/','\'))){throw 'Unexpected long-video qualification path'}
$long=Get-Content (Join-Path $longDir 'long-video.json') -Raw | ConvertFrom-Json
if(-not $long.passed -or -not $long.packaged -or -not $long.segmented.passed -or -not $models.longVideo.passed){throw 'Long-video release checks have not passed'}
if(-not $cowork.passed -or -not $cowork.packaged -or $cowork.version -ne '0.35.0' -or -not $cowork.conversationalVoice.passed -or -not $cowork.combinedTimeline.passed -or -not $cowork.combinedTimeline.cancelDuringDecode -or -not $cowork.combinedTimeline.silentVideoPartial -or -not $cowork.spokenCowork.passed -or -not $cowork.spokenCowork.cameraAndDictationInterrupt -or -not $cowork.spokenCowork.videoTranscript -or -not $cowork.cooperativeSpeechPriority -or -not $cowork.webcamAndMic.passed -or -not $cowork.webcamAndMic.lateStartupCancellation -or -not $formats.passed -or -not $models.passed -or -not $models.reviewedModelAction.passed -or -not $models.conversationalVoice.passed -or -not $models.combinedTimeline.passed -or -not $models.realWebcamModels.passed){throw 'Co-work release checks have not passed'}
if(-not $proof.passed -or -not $assets.passed -or -not $test.passed -or $test.version -ne '0.35.0' -or $tests -notmatch 'pass [1-9][0-9]*\b' -or $tests -notmatch 'fail 0\b'){throw 'Release checks have not passed'}
$motionDir=(Get-Content '.cache/release-0.35.0/latest-motion-test.txt' -Raw).Trim()
if(-not $motionDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/motion-').Replace('/','\'))){throw 'Unexpected motion acceptance path'}
$motion=Get-Content (Join-Path $motionDir 'motion.json') -Raw | ConvertFrom-Json
if(-not $motion.passed -or -not $motion.packaged -or -not $models.motion.passed){throw 'Motion release checks have not passed'}
$visualDir=(Get-Content '.cache/release-0.35.0/latest-visual-voice-test.txt' -Raw).Trim()
if(-not $visualDir.StartsWith((Join-Path $releaseRoot 'docs/qualification-0.35.0/visual-voice-').Replace('/','\'))){throw 'Unexpected visual voice acceptance path'}
$visual=Get-Content (Join-Path $visualDir 'visual-voice.json') -Raw | ConvertFrom-Json
if(-not $visual.passed -or -not $visual.packaged -or -not $visual.externalToolsSuppressed -or -not $models.visualVoice.passed){throw 'Visual voice release checks have not passed'}
$archive=Join-Path $releaseRoot 'dist-0.35.0/win-unpacked/resources/app.asar'
if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLower() -ne $proof.archiveSha256){throw 'Qualified app archive changed'}
$state=Get-Content 'desktop-data/state.json' -Raw | ConvertFrom-Json
if(@($state.chats | Where-Object { $_.taskRecord.status -in @('running','verifying') -or @($_.messages | Where-Object status -eq 'writing').Count -gt 0 }).Count){throw 'A user reply or task is active; finish it before restarting'}
$oldProcesses=@(Get-CimInstance Win32_Process -Filter "Name='Inferint.exe'" | Where-Object { $_.ExecutablePath -eq $oldExe })
if($oldProcesses.Count){throw 'Close the existing app using File > Exit before promotion'}
$backup=Join-Path $releaseRoot ('.change-backups/before-0.35.0-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath (Join-Path $releaseRoot 'desktop-data') -Destination (Join-Path $backup 'desktop-data') -Recurse
foreach($name in @('Start-Inferint.cmd','Start-Inferint.ps1')){Copy-Item -LiteralPath (Join-Path $releaseRoot $name) -Destination (Join-Path $backup $name)}
$before=(& node.exe scripts/app-profile-proof.cjs | ConvertFrom-Json)
foreach($name in @('Start-Inferint.cmd','Start-Inferint.ps1')){$file=Join-Path $releaseRoot $name;$text=[System.IO.File]::ReadAllText($file);if(-not $text.Contains('dist-0.34.0')){throw 'The launcher target changed unexpectedly'};[System.IO.File]::WriteAllText($file,$text.Replace('dist-0.34.0','dist-0.35.0'))}
$env:INFERINT_DATA_DIR=Join-Path $releaseRoot 'desktop-data'
$env:TEMP=Join-Path $releaseRoot '.cache/temp'
$env:TMP=$env:TEMP
Remove-Item Env:INFERINT_PACKAGE_TEST_DIR -ErrorAction SilentlyContinue
$newApp=Start-Process -FilePath $newExe -WorkingDirectory $releaseRoot -PassThru -RedirectStandardError (Join-Path $releaseRoot 'docs/qualification-0.35.0/installed.err.log')
Start-Sleep -Seconds 10
if($newApp.HasExited){throw 'The updated application exited during startup; the backup is retained'}
$after=(& node.exe scripts/app-profile-proof.cjs | ConvertFrom-Json)
if($before.conversationHistoryHash -ne $after.conversationHistoryHash -or $before.runnerSettingsHash -ne $after.runnerSettingsHash){throw 'The user profile changed during startup; inspect before claiming preservation'}
$result=@{version='0.35.0';pid=$newApp.Id;executable=$newExe;backup=$backup;packagedAcceptance=$testDir;coworkAcceptance=$coworkDir;realModelQualification=$modelsDir;conversationHistoryPreserved=$true;runnerSettingsPreserved=$true;previousReleasePreserved=(Test-Path -LiteralPath $oldExe);installed=(Get-Date).ToUniversalTime().ToString('o');before=$before;after=$after}
$result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath 'docs/qualification-0.35.0/deployment.json' -Encoding UTF8
$result | ConvertTo-Json -Depth 8
