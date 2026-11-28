$ErrorActionPreference='Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$mediaProcess=Start-Process -FilePath '.\node_modules\electron\dist\electron.exe' -ArgumentList 'test/cowork-media-formats.cjs' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru -RedirectStandardError 'docs/qualification-0.35.0/media-formats.err.log' -RedirectStandardOutput 'docs/qualification-0.35.0/media-formats.out.log'
if(-not $mediaProcess.WaitForExit(45000)){Stop-Process -Id $mediaProcess.Id -Force;throw 'Media format test timed out'}
$result=Get-Content 'docs/qualification-0.35.0/media-formats.json' -Raw | ConvertFrom-Json
if(-not $result.passed){Write-Output $result.error;throw 'Media format test failed'}
Write-Output 'MP4 and WebM decode, seeking and distinct scene checks passed.'
