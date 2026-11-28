param([string]$Executable)
$ErrorActionPreference='Stop'
function Get-ArchiveHash([string]$File){
 $stream=[IO.File]::OpenRead($File);$algorithm=[Security.Cryptography.SHA256]::Create()
 try{return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-','').ToLowerInvariant()}finally{$algorithm.Dispose();$stream.Dispose()}
}
$releaseRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $releaseRoot
$releaseVersion=(Get-Content package.json -Raw | ConvertFrom-Json).version
if(-not $Executable){$Executable='dist-'+$releaseVersion+'/win-unpacked/Inferint.exe'}
$releaseTest=Join-Path $releaseRoot ('docs/qualification-'+$releaseVersion+'/packaged-'+[Guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Path $releaseTest | Out-Null
[System.IO.File]::WriteAllText((Join-Path $releaseTest '.isolated-test'),('vision-release-'+$releaseVersion))
$env:INFERINT_DATA_DIR=$releaseTest
$env:INFERINT_PACKAGE_TEST_DIR=$releaseTest
$env:TEMP=Join-Path $releaseRoot '.cache/temp'
$env:TMP=$env:TEMP
$releaseExe=(Resolve-Path -LiteralPath $Executable).Path
$archive=Join-Path (Split-Path -Parent $releaseExe) 'resources/app.asar'
$archiveHash=Get-ArchiveHash $archive
$releaseProcess=Start-Process -FilePath $releaseExe -ArgumentList '--inferint-self-test','--vision-release-self-test' -WorkingDirectory $releaseRoot -WindowStyle Hidden -PassThru -RedirectStandardError ($releaseTest+'.err.log')
if(-not $releaseProcess.WaitForExit(360000)){Stop-Process -Id $releaseProcess.Id -Force;throw 'Packaged vision acceptance timed out'}
$receipt=Get-Content -LiteralPath (Join-Path $releaseTest 'vision-release.json') -Raw | ConvertFrom-Json
if($receipt.passed -ne $true -or -not $receipt.packaged -or $receipt.version -ne $releaseVersion){$receipt | ConvertTo-Json -Depth 10;throw 'Packaged vision acceptance failed'}
$workerPids=@($receipt.workers | ForEach-Object { $_.pid; $_.supervisorPid } | Where-Object { $_ } | Select-Object -Unique)
$cleanupDeadline=[DateTime]::UtcNow.AddSeconds(15)
do {
 $remaining=@($workerPids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
 if(-not $remaining.Count){break}
 Start-Sleep -Milliseconds 250
} while([DateTime]::UtcNow -lt $cleanupDeadline)
if($remaining.Count){throw ('Packaged workers survived their shutdown grace: '+($remaining -join ', '))}
if((Get-ArchiveHash $archive) -ne $archiveHash){throw 'Archive changed during packaged acceptance'}
@{passed=$true;version=$releaseVersion;archiveSha256=$archiveHash;receipt=(Join-Path $releaseTest 'vision-release.json')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $releaseTest 'package-binding.json') -Encoding UTF8
Set-Content -LiteralPath ('.cache/release-'+$releaseVersion+'/latest-test.txt') -Value $releaseTest
Write-Output ('Packaged vision and speech passed: '+$releaseTest)
exit 0
