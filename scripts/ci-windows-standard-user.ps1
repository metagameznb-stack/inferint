# GitHub-hosted Windows runners are elevated. Run native tests with a disposable
# standard account, never weakening the worker's production elevation checks.
param([Parameter(Mandatory=$true)][string]$Node)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true'){throw 'This account bootstrap is for disposable GitHub Actions runners only'}
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
if(-not $env:GITHUB_WORKSPACE -or $root -ne (Resolve-Path -LiteralPath $env:GITHUB_WORKSPACE).Path){throw 'CI workspace mismatch'}
$name='inferint'+[Guid]::NewGuid().ToString('N').Substring(0,12)
$password=ConvertTo-SecureString ('Iq!'+[Guid]::NewGuid().ToString('N')+[Guid]::NewGuid().ToString('N')) -AsPlainText -Force
$credential=[PSCredential]::new("$env:COMPUTERNAME\$name",$password)
try{
 $user=New-LocalUser -Name $name -Password $password -AccountNeverExpires
 Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user
 & icacls.exe $root /grant ('*'+$user.SID.Value+':(OI)(CI)M') /T /Q | Out-Null
 if($LASTEXITCODE -ne 0){throw 'Could not grant the CI account workspace access'}
 $child=Join-Path $root '.cache/ci-standard-user.ps1'
 New-Item -ItemType Directory -Force -Path (Split-Path -Parent $child) | Out-Null
 @'
param([string]$Root,[string]$Node)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $Root
$env:USERPROFILE=[Environment]::GetFolderPath('UserProfile')
$env:LOCALAPPDATA=Join-Path $env:USERPROFILE 'AppData/Local'
$env:APPDATA=Join-Path $env:USERPROFILE 'AppData/Roaming'
$env:TEMP=Join-Path $Root '.cache/ci-temp'
$env:TMP=$env:TEMP
$env:ELECTRON_BUILDER_CACHE=Join-Path $Root '.cache/ci-builder'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
# Do not forward runner credentials or workflow command channels to test tools.
Get-ChildItem Env: | Where-Object {$_.Name -match '^(GITHUB_|ACTIONS_|RUNNER_)|TOKEN|SECRET'} | ForEach-Object {Remove-Item -LiteralPath ('Env:'+ $_.Name)}
& $Node scripts/ci-platform-gate.cjs
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
& $Node test/setup-runtime-live.cjs --download
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $Node scripts/build-platform-release.cjs --profile alpha --formats nsis,zip --existing-sdk
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $Node scripts/build-platform-release.cjs --profile core-preview --formats dir --existing-sdk
exit $LASTEXITCODE
'@ | Set-Content -LiteralPath $child -Encoding UTF8
 $arguments=@('-NoProfile','-ExecutionPolicy','Bypass','-File',('"'+$child+'"'),'-Root',('"'+$root+'"'),'-Node',('"'+$Node+'"'))
 $stdout=Join-Path $root '.cache/ci-standard-user.stdout.log'
 $stderr=Join-Path $root '.cache/ci-standard-user.stderr.log'
 $process=Start-Process -FilePath 'powershell.exe' -Credential $credential -LoadUserProfile -WindowStyle Hidden -ArgumentList $arguments -RedirectStandardOutput $stdout -RedirectStandardError $stderr -Wait -PassThru
 Get-Content -LiteralPath $stdout,$stderr -Encoding UTF8 -Tail 100
 if($process.ExitCode -ne 0){throw ('Standard-user platform gate failed: '+$process.ExitCode)}
}finally{if(Get-LocalUser -Name $name -ErrorAction SilentlyContinue){Remove-LocalUser -Name $name}}
