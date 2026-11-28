param([switch]$RebuildUnqualified)
$ErrorActionPreference='Stop'
$releaseRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $releaseRoot
$env:TEMP=Join-Path $releaseRoot '.cache/temp'
$env:TMP=$env:TEMP
$env:ELECTRON_BUILDER_CACHE=Join-Path $releaseRoot '.cache/electron-builder'
$releaseVersion=(Get-Content package.json -Raw | ConvertFrom-Json).version
$qualification='docs/qualification-'+$releaseVersion
$configFile='.cache/release-'+$releaseVersion+'/electron-builder.json'
if(Test-Path -LiteralPath ('dist-'+$releaseVersion+'/win-unpacked/Inferint.exe')){
 if(-not $RebuildUnqualified -or (Test-Path -LiteralPath (Join-Path $qualification 'release-acceptance.json'))){throw 'Release output already exists; qualified builds cannot be overwritten'}
 $previousArchive='dist-'+$releaseVersion+'/win-unpacked/resources/app.asar'
 $archiveBackup='.cache/release-'+$releaseVersion+'/failed-'+[Guid]::NewGuid().ToString('N').Substring(0,8)+'.asar'
 Copy-Item -LiteralPath $previousArchive -Destination $archiveBackup
 if(Test-Path -LiteralPath ($previousArchive+'.unpacked')){Copy-Item -LiteralPath ($previousArchive+'.unpacked') -Destination ($archiveBackup+'.unpacked') -Recurse}
}
New-Item -ItemType Directory -Force -Path $env:TEMP,$qualification | Out-Null
& node.exe scripts/build-supervisor.cjs
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
& node.exe scripts/prepare-app-release.cjs
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
$releaseConfig=Get-Content -LiteralPath $configFile -Raw | ConvertFrom-Json
if($releaseConfig.directories.output -ne ('dist-'+$releaseVersion) -or $releaseConfig.files -notcontains 'src/**/*' -or -not $releaseConfig.electronDist){throw 'Release packaging settings are incomplete'}
& node.exe node_modules/electron-builder/cli.js --win --x64 --dir --config $configFile *> (Join-Path $qualification 'build.log')
$releaseExit=$LASTEXITCODE
Get-Content (Join-Path $qualification 'build.log') -Tail 20
exit $releaseExit
