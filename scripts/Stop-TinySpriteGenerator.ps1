$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$record = Get-Content -LiteralPath (Join-Path $workspace '.cache\sprite-generator\server.json') -Raw | ConvertFrom-Json
$process = Get-Process -Id $record.pid -ErrorAction SilentlyContinue
if (-not $process) { Write-Output 'The recorded sprite generator is not running.'; exit 0 }
$native = Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$record.pid)
$expectedStart = if ($record.startedUtc -is [datetime]) { $record.startedUtc.ToUniversalTime() } else { [datetime]::Parse($record.startedUtc,[Globalization.CultureInfo]::InvariantCulture,[Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() }
if ($native.ExecutablePath -ne $record.python -or $process.StartTime.ToUniversalTime().Ticks -ne $expectedStart.Ticks -or $native.CommandLine.IndexOf($record.base,[StringComparison]::OrdinalIgnoreCase) -lt 0 -or $record.base -ne (Join-Path $workspace '.cache\sprite-generator\comfy')) { throw 'Generator process identity changed; refusing to stop another process.' }
$queue = Invoke-RestMethod -Uri 'http://127.0.0.1:8190/queue' -TimeoutSec 3
if (@($queue.queue_running).Count -or @($queue.queue_pending).Count) { throw 'The local generator has active/queued work. Finish or cancel it before stopping the server.' }
Stop-Process -Id $process.Id -ErrorAction Stop
Write-Output 'Stopped only the recorded isolated sprite generator. Other inference servers are unchanged.'
