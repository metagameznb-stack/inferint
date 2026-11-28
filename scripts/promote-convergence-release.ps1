$ErrorActionPreference='Stop'
$releaseRoot=(Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
Set-Location -LiteralPath $releaseRoot
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$tracker=Get-Content docs/milestones.json -Raw | ConvertFrom-Json
$previous=$tracker.release.lastDeployedVersion
$qualification=Join-Path $releaseRoot ('docs/qualification-'+$version)
$proof=Get-Content (Join-Path $qualification 'release-acceptance.json') -Raw | ConvertFrom-Json
if(-not $proof.passed -or $proof.version -ne $version -or $previous -eq $version){throw 'A new qualified release is required'}
$distribution=Get-Content (Join-Path $qualification 'distribution.json') -Raw | ConvertFrom-Json
if(-not $distribution.passed -or -not $distribution.allEntryHashesVerified -or $distribution.archiveSha256 -ne $proof.archiveSha256){throw 'Verified distribution does not match the qualified archive'}
$candidate=(Resolve-Path -LiteralPath ('dist-'+$version+'/win-unpacked/Inferint.exe')).Path
$old=(Resolve-Path -LiteralPath ('dist-'+$previous+'/win-unpacked/Inferint.exe')).Path
$archive=Join-Path (Split-Path -Parent $candidate) 'resources/app.asar'
if((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $proof.archiveSha256){throw 'Candidate archive changed'}
& node.exe scripts/assess-convergence-release.cjs $proof.journey *> (Join-Path $qualification 'promotion-gate.log')
if($LASTEXITCODE -ne 0){throw 'Current release gate failed'}
$open=@(Get-CimInstance Win32_Process -Filter "Name='Inferint.exe'" | Where-Object {$_.ExecutablePath -eq $old -or $_.ExecutablePath -eq $candidate})
if($open.Count){throw 'Close the current Inferint app before promotion; its open conversations will not be interrupted automatically'}
$data=(Resolve-Path -LiteralPath 'desktop-data').Path
if(-not $data.StartsWith($releaseRoot+[IO.Path]::DirectorySeparatorChar) -or ((Get-Item -LiteralPath $data).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Unexpected production data directory'}
if(Get-ChildItem -LiteralPath $data -Recurse -Force | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){throw 'Review linked data before creating a release backup'}
$stateFile=Join-Path $data 'state.json'
$before=(Get-FileHash -LiteralPath $stateFile -Algorithm SHA256).Hash
$launchers=@('Start-Inferint.cmd','Start-Inferint.ps1')
foreach($name in $launchers){if(-not [IO.File]::ReadAllText((Join-Path $releaseRoot $name)).Contains('dist-'+$previous)){throw 'Launcher target changed unexpectedly'}}
$backup=Join-Path $releaseRoot ('.change-backups/before-'+$version+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath $data -Destination (Join-Path $backup 'desktop-data') -Recurse
foreach($name in $launchers){Copy-Item -LiteralPath (Join-Path $releaseRoot $name) -Destination (Join-Path $backup $name)}
if((Get-FileHash -LiteralPath (Join-Path $backup 'desktop-data/state.json') -Algorithm SHA256).Hash -ne $before){throw 'Data backup did not match'}
foreach($name in $launchers){$file=Join-Path $releaseRoot $name;[IO.File]::WriteAllText($file,[IO.File]::ReadAllText($file).Replace('dist-'+$previous,'dist-'+$version))}
if((Get-FileHash -LiteralPath $stateFile -Algorithm SHA256).Hash -ne $before){throw 'Production state changed during promotion'}
@{version=$version;previous=$previous;launchersPromoted=$true;productionFirstLaunchPending=$true;dataUnchanged=$true;stateSha256=$before.ToLowerInvariant();backup=$backup;archiveSha256=$proof.archiveSha256;previousReleasePreserved=(Test-Path -LiteralPath $old);promoted=(Get-Date).ToUniversalTime().ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $qualification 'deployment.json') -Encoding UTF8
Write-Output ('Promoted qualified launchers to '+$version+'; previous release and production data preserved. Production app was not opened automatically.')
