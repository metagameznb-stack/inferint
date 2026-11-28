param([switch]$NativeBaseOnly, [switch]$IncludeNativeBase, [switch]$ProbeNativeInput, [string]$BaseProfile='qwen35-4b', [string]$BasePort='', [string]$BaseModel='', [string]$Output='docs/qualification-vision-ranking/qwen35-4b')
$ErrorActionPreference='Stop'
$visionRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $visionRoot
$visionArgs=@('scripts/benchmark-vision-matrix.cjs','--output',$Output)
$visionArgs+=@('--base-profile',$BaseProfile)
if($IncludeNativeBase){$visionArgs+='--include-native-base'}
if($ProbeNativeInput){$visionArgs+='--probe-native-input'}
if($BasePort){$visionArgs+=@('--base-port',$BasePort)}
if($BaseModel){$visionArgs+=@('--base-model',$BaseModel)}
if($NativeBaseOnly){$visionArgs+='--native-base-only'}
& node.exe @visionArgs
exit $LASTEXITCODE
