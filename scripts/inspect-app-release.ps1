$ErrorActionPreference='Stop'
$releaseRoot=Split-Path -Parent $PSScriptRoot
$appProcesses=@(Get-CimInstance Win32_Process -Filter "Name='Inferint.exe'" | Where-Object { $_.ExecutablePath -like "$releaseRoot\dist-*\win-unpacked\Inferint.exe" } | Select-Object ProcessId,ParentProcessId,ExecutablePath)
$links=@()
$shortcutShell=New-Object -ComObject WScript.Shell
foreach($folder in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){if($folder -and (Test-Path -LiteralPath $folder)){foreach($file in Get-ChildItem -LiteralPath $folder -Filter '*Inferint*.lnk' -Recurse -ErrorAction SilentlyContinue){$link=$shortcutShell.CreateShortcut($file.FullName);$links+=@{path=$file.FullName;target=$link.TargetPath;arguments=$link.Arguments}}}}
@{processes=$appProcesses;shortcuts=$links} | ConvertTo-Json -Depth 6
