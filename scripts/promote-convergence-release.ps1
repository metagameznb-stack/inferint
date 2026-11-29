param([switch]$PrepareOnly)
$ErrorActionPreference='Stop'
# A Node child can inherit another PowerShell edition's module search path.
# Load the current host's installed utility module explicitly for Get-FileHash.
Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Utility/Microsoft.PowerShell.Utility.psd1') -Force -ErrorAction Stop
$releaseRoot=(Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).Path
Set-Location -LiteralPath $releaseRoot
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$tracker=Get-Content docs/milestones.json -Raw | ConvertFrom-Json
$previous=$tracker.release.lastDeployedVersion
$qualification=Join-Path $releaseRoot ('docs/qualification-'+$version)
$proof=Get-Content (Join-Path $qualification 'release-acceptance.json') -Raw | ConvertFrom-Json
if(-not $proof.passed -or $proof.version -ne $version -or $previous -eq $version){throw 'A new qualified release is required'}
if(-not $PrepareOnly){
 $startup=Get-Content (Join-Path $qualification 'startup-acceptance.json') -Raw | ConvertFrom-Json
 if(-not $startup.passed -or -not $startup.actualBootChanged -or -not $startup.cleanupPassed -or -not $startup.crash.passed -or -not $startup.crash.coldRunnerStarted -or -not $startup.crash.partialRetained -or -not $startup.crash.noReplay -or -not $startup.noReplay.noAutomaticTurn -or $startup.archiveSha256 -ne $proof.archiveSha256 -or $startup.version -ne $version){throw 'Real packaged crash, cold runner startup and Windows reboot acceptance are required for this archive'}
}
$distribution=Get-Content (Join-Path $qualification 'distribution.json') -Raw | ConvertFrom-Json
if(-not $distribution.passed -or -not $distribution.allEntryHashesVerified -or $distribution.archiveSha256 -ne $proof.archiveSha256){throw 'Verified distribution does not match the qualified archive'}
if((Get-FileHash -LiteralPath $distribution.artifact -Algorithm SHA256).Hash.ToLowerInvariant() -ne $distribution.sha256 -or (Get-Item -LiteralPath $distribution.artifact).Length -ne $distribution.bytes){throw 'Distribution ZIP changed after qualification'}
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
# Hash every durable file, including attachments/runtime state, before copying.
# Compare the complete source and destination inventories again before promotion.
function Get-DataManifest([string]$directory){
 $rows=@(Get-ChildItem -LiteralPath $directory -File -Recurse -Force | Sort-Object FullName | ForEach-Object {
  [ordered]@{path=$_.FullName.Substring($directory.Length+1);bytes=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}
 })
 return ConvertTo-Json -InputObject $rows -Depth 4 -Compress
}
$manifest=Get-DataManifest $data
$preparationFile=Join-Path $qualification 'promotion-preparation.json'
if(Test-Path -LiteralPath $preparationFile){
 $preparation=Get-Content -LiteralPath $preparationFile -Raw | ConvertFrom-Json
 if($preparation.version -ne $version -or $preparation.archiveSha256 -ne $proof.archiveSha256 -or -not $preparation.completeDataBackupVerified){throw 'Prepared promotion identity changed'}
 $backup=(Resolve-Path -LiteralPath $preparation.backup).Path
 if(-not $backup.StartsWith((Join-Path $releaseRoot ('.change-backups/before-'+$version+'-')),[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected prepared backup path'}
 if([IO.File]::ReadAllText((Join-Path $backup 'data-manifest.json')) -ne $manifest){throw 'Production data changed since preparation; review and prepare a new backup'}
 foreach($name in $launchers){if((Get-FileHash -LiteralPath (Join-Path $releaseRoot $name)).Hash -ne (Get-FileHash -LiteralPath (Join-Path $backup $name)).Hash){throw 'Launcher changed since preparation'}}
}else{
 $backup=Join-Path $releaseRoot ('.change-backups/before-'+$version+'-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
 New-Item -ItemType Directory -Path $backup | Out-Null
 Copy-Item -LiteralPath $data -Destination (Join-Path $backup 'desktop-data') -Recurse
 foreach($name in $launchers){Copy-Item -LiteralPath (Join-Path $releaseRoot $name) -Destination (Join-Path $backup $name)}
}
if((Get-DataManifest (Join-Path $backup 'desktop-data')) -ne $manifest -or (Get-DataManifest $data) -ne $manifest){throw 'Complete data backup did not match or source changed'}
[IO.File]::WriteAllText((Join-Path $backup 'data-manifest.json'),$manifest)
$preparation=@{version=$version;previous=$previous;backup=$backup;archiveSha256=$proof.archiveSha256;completeDataBackupVerified=$true;prepared=(Get-Date).ToUniversalTime().ToString('o')}
$preparation | ConvertTo-Json | Set-Content -LiteralPath $preparationFile -Encoding UTF8
if($PrepareOnly){Write-Output ('Prepared and fully verified backup: '+$backup+'. No launchers changed.');exit 0}
try{
 foreach($name in $launchers){$file=Join-Path $releaseRoot $name;[IO.File]::WriteAllText($file,[IO.File]::ReadAllText($file).Replace('dist-'+$previous,'dist-'+$version))}
 $env:INFERINT_PROMOTION_PLAN=$preparationFile
 $shortcutOut=Join-Path $qualification 'shortcut-promotion.log'
 $shortcutErr=Join-Path $qualification 'shortcut-promotion-error.log'
 $shortcutProcess=Start-Process -FilePath (Join-Path $releaseRoot 'node_modules/electron/dist/electron.exe') -ArgumentList @((Join-Path $releaseRoot 'scripts/promote-release-shortcut.cjs')) -WindowStyle Hidden -PassThru -Wait -RedirectStandardOutput $shortcutOut -RedirectStandardError $shortcutErr
 if($shortcutProcess.ExitCode -ne 0){throw 'Notification shortcut promotion failed; launchers restored. Inspect shortcut-promotion-error.log.'}
}catch{
 foreach($name in $launchers){Copy-Item -LiteralPath (Join-Path $backup $name) -Destination (Join-Path $releaseRoot $name) -Force}
 throw
}
if((Get-FileHash -LiteralPath $stateFile -Algorithm SHA256).Hash -ne $before){throw 'Production state changed during promotion'}
@{version=$version;previous=$previous;launchersPromoted=$true;productionFirstLaunchPending=$true;dataUnchanged=$true;completeDataBackupVerified=$true;stateSha256=$before.ToLowerInvariant();backup=$backup;archiveSha256=$proof.archiveSha256;actualRebootAccepted=$true;previousReleasePreserved=(Test-Path -LiteralPath $old);promoted=(Get-Date).ToUniversalTime().ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $qualification 'deployment.json') -Encoding UTF8
Write-Output ('Promoted qualified launchers to '+$version+'; previous release and production data preserved. Production app was not opened automatically.')
