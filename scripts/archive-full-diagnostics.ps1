$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if((Get-Location).Path -ne 'E:\agent\inferint'){throw 'Unexpected maintenance workspace'}
$deadline=[DateTime]::UtcNow.AddSeconds(15)
do {
 $remaining=@(Get-CimInstance Win32_Process -Filter "Name='Inferint.exe'" | Where-Object { $_.ExecutablePath -like 'E:\agent\inferint\dist-*' })
 if(-not $remaining.Count){break}
 Start-Sleep -Milliseconds 250
}while([DateTime]::UtcNow -lt $deadline)
if($remaining.Count){throw 'Close Inferint normally before offline diagnostic maintenance'}
& node.exe scripts/archive-full-diagnostics.cjs
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
& powershell.exe -NoProfile -File .\Start-Inferint.ps1
