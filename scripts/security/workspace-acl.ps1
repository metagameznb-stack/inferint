param(
 [ValidateSet('Snapshot','Apply','Verify','Restore')][string]$Action='Verify',
 [string]$SnapshotHash
)
$ErrorActionPreference='Stop'
if($PSVersionTable.PSEdition -eq 'Core'){throw 'Run this tool with Windows PowerShell 5.1 (System.Web.Extensions required).'}
$aclRoot=[IO.Path]::GetFullPath((Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
if($aclRoot -ne 'E:\agent\inferint'){throw 'This permission tool is restricted to E:\agent\inferint.'}
Set-Location -LiteralPath $aclRoot
Add-Type -Path (Join-Path $PSScriptRoot 'WorkspaceAcl.cs') -ReferencedAssemblies System.Web.Extensions
$receiptRoot=Join-Path $aclRoot 'docs/hardening-layer-1'
$snapshotFile=Join-Path $receiptRoot 'native-original.jsonl'
$manifestFile=Join-Path $receiptRoot 'manifest.json'
$applyFile=Join-Path $receiptRoot 'apply.json'
$verifyFile=Join-Path $receiptRoot 'verify.json'
$restoreFile=Join-Path $receiptRoot 'restore.json'
$expectedOwner='S-1-5-21-668987351-2708414279-4204749802-1001'
$currentOwner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if($currentOwner -ne $expectedOwner){throw 'Run as the existing normal app owner; do not switch account.'}
function Write-Receipt($file,$value){[IO.File]::WriteAllText($file,($value|ConvertTo-Json -Depth 15),[Text.UTF8Encoding]::new($false))}
function Parent-Proof {
 @('E:\','E:\agent') | ForEach-Object {
  $descriptor=(Get-Acl -LiteralPath $_).Sddl
  $foreign=[WorkspaceAcl]::ForeignAccess($_)
  if(($foreign -band 0x40) -ne 0){throw "Parent grants unrelated users delete-child authority: $_"}
  [ordered]@{path=$_;sddl=$descriptor;foreignMask=$foreign}
 }
}
function Assert-Hash {
 if($SnapshotHash -notmatch '^[a-fA-F0-9]{64}$'){throw 'Supply the reviewed snapshot SHA256 with -SnapshotHash.'}
 if((Get-FileHash -LiteralPath $snapshotFile -Algorithm SHA256).Hash -ne $SnapshotHash){throw 'Snapshot SHA256 does not match.'}
}
function Assert-Parents($manifest) {
 $current=@(Parent-Proof)
 for($i=0;$i -lt $current.Count;$i++){if($current[$i].sddl -ne $manifest.parents[$i].sddl){throw 'A parent permission boundary changed.'}}
}
function Verify-Layer {
 $structure=[WorkspaceAcl]::VerifyStructure($aclRoot)
 if($structure.failures.Count){throw ($structure.failures -join '; ')}
 $access=[WorkspaceAcl]::VerifyAuthz($aclRoot)
 if($access.failures.Count){throw ($access.failures -join '; ')}
 Assert-Parents $manifest
 # Exercise actual normal-owner file access, without modifying user data.
 $probe=Join-Path $receiptRoot 'owner-access-probe.txt'
 [IO.File]::WriteAllText($probe,'owner ACL verification',[Text.UTF8Encoding]::new($false))
 if([IO.File]::ReadAllText($probe) -ne 'owner ACL verification'){throw 'Owner read/write failed.'}
 foreach($critical in @('desktop-data/state.json','desktop-data/Local State','dist-0.35.0/win-unpacked/Inferint.exe','dist-0.35.0/win-unpacked/resources/app.asar')) {
  $stream=[IO.File]::Open((Join-Path $aclRoot $critical),[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite)
  try{if($stream.ReadByte() -lt 0){throw "Empty critical file: $critical"}}finally{$stream.Dispose()}
 }
 [ordered]@{utc=[DateTime]::UtcNow.ToString('o');passed=$true;structure=$structure;authz=$access;parentsUnchanged=$true;ownerReadWrite=$true}
}
if($Action -eq 'Snapshot') {
 if(Get-Process Inferint -ErrorAction SilentlyContinue){throw 'Close Inferint normally before taking the ACL baseline.'}
 New-Item -ItemType Directory -Path $receiptRoot -Force | Out-Null
 if(Test-Path -LiteralPath $snapshotFile){throw 'The original native snapshot already exists; never overwrite it.'}
 # All receipt paths exist before the tree snapshot, so a later write cannot add an unreviewed target.
 foreach($file in @($manifestFile,$applyFile,$verifyFile,$restoreFile,(Join-Path $receiptRoot 'owner-access-probe.txt'))){if(-not(Test-Path -LiteralPath $file)){[IO.File]::WriteAllText($file,'{}')}}
 $parents=@(Parent-Proof)
 $baseline=[WorkspaceAcl]::Snapshot($aclRoot,$snapshotFile)
 if(@($baseline.owners.Keys | Where-Object {$_ -notin @($expectedOwner,'S-1-5-18','S-1-5-32-544')}).Count){throw 'Unexpected file owner requires review; no permissions changed.'}
 $digest=(Get-FileHash -LiteralPath $snapshotFile -Algorithm SHA256).Hash.ToLowerInvariant()
 $manifest=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');root=$aclRoot;owner=$expectedOwner;snapshotSha256=$digest;baseline=$baseline;parents=$parents}
 Write-Receipt $manifestFile $manifest
 $manifest | ConvertTo-Json -Depth 15
 exit 0
}
$manifest=Get-Content -LiteralPath $manifestFile -Raw | ConvertFrom-Json
if($manifest.root -ne $aclRoot -or $manifest.owner -ne $expectedOwner){throw 'Snapshot scope does not match this workspace.'}
if($Action -eq 'Apply') {
 Assert-Hash
 if(Get-Process Inferint -ErrorAction SilentlyContinue){throw 'Close Inferint normally before applying permissions.'}
 Assert-Parents $manifest
 try {
  $applied=[WorkspaceAcl]::Apply($aclRoot,$snapshotFile,$expectedOwner)
  $verification=Verify-Layer
  Write-Receipt $applyFile ([ordered]@{utc=[DateTime]::UtcNow.ToString('o');passed=$true;snapshotSha256=$SnapshotHash;repair=$applied;verification=$verification})
  $verification | ConvertTo-Json -Depth 15
 } catch {
  $originalFailure=$_
  try {$restored=[WorkspaceAcl]::Restore($aclRoot,$snapshotFile);Write-Receipt $restoreFile @{utc=[DateTime]::UtcNow.ToString('o');automatic=$true;result=$restored;reason=$originalFailure.Exception.Message}} catch {throw "ACL repair failed and automatic rollback also failed: $originalFailure / $_"}
  throw $originalFailure
 }
} elseif($Action -eq 'Restore') {
 Assert-Hash
 if(Get-Process Inferint -ErrorAction SilentlyContinue){throw 'Close Inferint normally before restoring permissions.'}
 $restored=[WorkspaceAcl]::Restore($aclRoot,$snapshotFile)
 Assert-Parents $manifest
 Write-Receipt $restoreFile @{utc=[DateTime]::UtcNow.ToString('o');automatic=$false;result=$restored}
 $restored | ConvertTo-Json -Depth 10
} else {
 $verification=Verify-Layer
 Write-Receipt $verifyFile $verification
 $verification | ConvertTo-Json -Depth 15
}
