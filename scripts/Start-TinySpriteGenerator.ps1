param([string]$ComfyRoot = 'E:\ComfyUI')
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$base = Join-Path $workspace '.cache\sprite-generator\comfy'
$python = Join-Path $ComfyRoot 'venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python) -or -not (Test-Path -LiteralPath (Join-Path $ComfyRoot 'main.py'))) { throw 'Choose an existing ComfyUI installation with its Python environment.' }
if (-not (Test-Path -LiteralPath (Join-Path $base 'custom_nodes\inferint_sprite\model-root.json'))) { throw 'Run node scripts/prepare-tiny-sprite.cjs first.' }
$probe = [Net.Sockets.TcpClient]::new()
try { $attempt = $probe.ConnectAsync('127.0.0.1',8190); if ($attempt.Wait(1500) -and $probe.Connected) { throw 'Port 8190 is already in use. Inspect its owner before starting another generator.' } } catch [AggregateException] { } finally { $probe.Dispose() }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$stdout = Join-Path $workspace ('.cache\sprite-generator\comfy-'+$stamp+'.stdout.log')
$stderr = Join-Path $workspace ('.cache\sprite-generator\comfy-'+$stamp+'.stderr.log')
$arguments = @(('"' + (Join-Path $ComfyRoot 'main.py') + '"'),'--base-directory',('"'+$base+'"'),'--listen','127.0.0.1','--port','8190','--disable-auto-launch','--disable-api-nodes','--disable-all-custom-nodes','--whitelist-custom-nodes','inferint_sprite','--preview-method','none','--lowvram','--reserve-vram','2','--disable-metadata')
$process = Start-Process -FilePath $python -ArgumentList $arguments -WorkingDirectory $ComfyRoot -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
$record = [pscustomobject]@{pid=$process.Id;python=[IO.Path]::GetFullPath($python);base=$base;port=8190;startedUtc=$process.StartTime.ToUniversalTime().ToString('o');stdout=$stdout;stderr=$stderr}
$record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $workspace '.cache\sprite-generator\server.json')
for ($attempt=0; $attempt -lt 120; $attempt++) {
    $process.Refresh()
    if ($process.HasExited) { throw ('Generator failed to start. Inspect '+$stderr) }
    try { $info = Invoke-RestMethod -Uri 'http://127.0.0.1:8190/object_info/InferintTinySpriteSheet' -TimeoutSec 2; if ($info.InferintTinySpriteSheet) { Write-Output 'Tiny sprite generator ready on http://127.0.0.1:8190. Models load only for creation and unload afterward.'; Write-Output ('Workflow profiles: '+(Join-Path $workspace 'resources\sprite\workflows')); exit 0 } } catch { }
    Start-Sleep -Seconds 1
}
throw ('Generator readiness timed out. Inspect '+$stderr+'; the recorded owned process was not replaced or automatically retried.')
