param()
$env:PATH='C:\Program Files\nodejs;'+$env:PATH
$env:TEMP=Join-Path $PSScriptRoot '.cache\temp'
$env:TMP=$env:TEMP
$env:INFERINT_DATA_DIR=Join-Path $PSScriptRoot 'workspace-data'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
Start-Process -FilePath (Join-Path $PSScriptRoot 'node_modules\electron\dist\electron.exe') -ArgumentList @($PSScriptRoot) -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
