$ErrorActionPreference='Stop'
if($PSVersionTable.PSEdition -eq 'Core'){throw 'Run with Windows PowerShell 5.1.'}
$workspace=[IO.Path]::GetFullPath((Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
if($workspace -ne 'E:\agent\inferint'){throw 'Unexpected fixture workspace.'}
Add-Type -Path (Join-Path $PSScriptRoot 'WorkspaceAcl.cs') -ReferencedAssemblies System.Web.Extensions
$fixtureParent=Join-Path $workspace '.cache/security-acl-fixtures'
New-Item -ItemType Directory -Path $fixtureParent -Force | Out-Null
$fixture=Join-Path $fixtureParent ([Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixture -Force | Out-Null
[IO.File]::WriteAllText((Join-Path $fixture '.acl-fixture'),'disposable permission fixture')
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$capability='S-1-15-3-1024-395641907-2340533657-1796656376-1949871151-3167452726-3934347287-2361051074-3061173417'
$protected=Join-Path $fixture 'explicit.txt'
[IO.File]::WriteAllText($protected,'fixture bytes must remain unchanged')
$acl=Get-Acl -LiteralPath $protected
$acl.SetAccessRuleProtection($true,$true)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($capability),'Read','Allow'))
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-1-0'),'Modify','Allow'))
Set-Acl -LiteralPath $protected -AclObject $acl
$hash=(Get-FileHash -LiteralPath $protected).Hash
$snapshot=Join-Path $fixtureParent ((Split-Path $fixture -Leaf)+'.jsonl')
$original=[WorkspaceAcl]::Snapshot($fixture,$snapshot)
if(-not $original.broadAllows){throw 'Fixture did not reproduce broad permissions.'}
if(-not ([WorkspaceAcl]::ForeignAccess($protected) -band 3)){throw 'Foreign-access positive control failed.'}
$result=[WorkspaceAcl]::Apply($fixture,$snapshot,$owner)
[WorkspaceAcl]::Snapshot($fixture,($snapshot+'.applied')) | Out-Null
$structural=[WorkspaceAcl]::VerifyStructure($fixture)
$access=[WorkspaceAcl]::VerifyAuthz($fixture)
if($structural.failures.Count -or $access.failures.Count){throw 'Fixture permission verification failed.'}
if((Get-FileHash -LiteralPath $protected).Hash -ne $hash){throw 'Fixture data changed.'}
if(-not ((Get-Acl -LiteralPath $protected).Sddl.Contains($capability))){throw 'Specific capability grant was lost.'}
[IO.File]::WriteAllText((Join-Path $fixture '.acl-fixture'),'owner can still write')
$restored=[WorkspaceAcl]::Restore($fixture,$snapshot)
$exact=[WorkspaceAcl]::VerifyRestored($fixture,$snapshot)
if(-not ([WorkspaceAcl]::ForeignAccess($protected) -band 3)){throw 'Rollback did not restore original effective permissions.'}
# A hardlink must be rejected before any ACL write.
$linked=Join-Path $fixture 'linked.txt'
New-Item -ItemType HardLink -Path $linked -Target $protected | Out-Null
$refused=$false
try{[WorkspaceAcl]::Snapshot($fixture,($snapshot+'.hardlink')) | Out-Null}catch{if($_.Exception.ToString().Contains('multiply-linked')){$refused=$true}else{throw}}
if(-not $refused){throw 'Multiply-linked file was not rejected.'}
Remove-Item -LiteralPath $linked
# A junction is also rejected, without touching its target.
$junction=Join-Path $fixture 'junction'
New-Item -ItemType Junction -Path $junction -Target $fixtureParent | Out-Null
$linkRefused=$false
try{[WorkspaceAcl]::Snapshot($fixture,($snapshot+'.junction')) | Out-Null}catch{if($_.Exception.ToString().Contains('link or leaves')){$linkRefused=$true}else{throw}}
if(-not $linkRefused){throw 'Reparse point was not rejected.'}
[IO.Directory]::Delete($junction,$false)
$final=[WorkspaceAcl]::VerifyRestored($fixture,$snapshot)
$receipt=[ordered]@{utc=[DateTime]::UtcNow.ToString('o');passed=$true;fixture=$fixture;baseline=$original;repair=$result;structure=$structural;authz=$access;rollbackAcesOwnerGroupProtectionMatch=$true;windowsInheritanceBookkeepingMayNormalize=$true;dataHashUnchanged=$true;specificGrantPreserved=$true;hardlinkRefused=$refused;junctionRefused=$linkRefused}
[IO.File]::WriteAllText((Join-Path $fixtureParent 'latest.json'),($receipt|ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
$receipt | ConvertTo-Json -Depth 12
