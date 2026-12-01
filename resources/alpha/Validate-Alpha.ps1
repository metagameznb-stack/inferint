param(
    [Parameter(Mandatory=$true)][string]$Model,
    [string]$TestRoot = (Join-Path $env:LOCALAPPDATA ('Inferint-Alpha\validation-' + [guid]::NewGuid().ToString('N'))),
    [int]$Port = 19291
)
$ErrorActionPreference = 'Stop'
# Every run gets a new disposable profile. This never uses production history.
& (Join-Path $PSScriptRoot 'Verify-Alpha.ps1') -PackageRoot $PSScriptRoot
$modelFile = Get-Item -LiteralPath $Model
if ($modelFile.PSIsContainer -or $modelFile.Extension -ne '.gguf' -or $modelFile.Length -gt 2GB) { throw 'Use a compatible small chat GGUF (at most 2 GiB) for this bounded CPU test.' }
if ($Port -lt 1024 -or $Port -gt 65535) { throw 'Choose a non-privileged local test port.' }
if (Test-Path -LiteralPath $TestRoot) { throw 'Choose a new test folder. Existing data is never overwritten.' }
$freeMemory = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory * 1KB
if ($freeMemory -lt 6GB) { throw 'At least 6 GiB of free RAM is required for this test recipe.' }
$root = [IO.Path]::GetFullPath($TestRoot)
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
if ($drive.AvailableFreeSpace -lt ($modelFile.Length + 2GB)) { throw 'Insufficient free disk space for the isolated test.' }
$fixture = Join-Path $root 'fixtures'
$profile = Join-Path $root 'profile'
New-Item -ItemType Directory -Path $fixture,$profile,(Join-Path $profile 'temp') | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'app\resources\embeddings\qwen3\cpu') -Destination (Join-Path $fixture 'runtime') -Recurse
Copy-Item -LiteralPath $modelFile.FullName -Destination (Join-Path $fixture 'model.gguf')
if ((Get-FileHash -LiteralPath $modelFile.FullName).Hash -ne (Get-FileHash -LiteralPath (Join-Path $fixture 'model.gguf')).Hash) { throw 'Test model copy failed verification.' }
Set-Content -LiteralPath (Join-Path $profile '.alpha-test') -Value 'Disposable alpha acceptance profile'
foreach ($phase in 1,2) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = Join-Path $PSScriptRoot 'app\Inferint.exe'
    $info.Arguments = '--inferint-alpha --inferint-self-test --alpha-onboarding-self-test'
    $info.WorkingDirectory = $PSScriptRoot
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    foreach ($key in @('ELECTRON_RUN_AS_NODE','NODE_OPTIONS','INFERINT_PROMOTE_NOTIFICATION_SHORTCUT')) { $info.EnvironmentVariables.Remove($key) }
    $info.EnvironmentVariables['PATH'] = "$env:SystemRoot\System32;$env:SystemRoot"
    $info.EnvironmentVariables['INFERINT_DATA_DIR'] = $profile
    $info.EnvironmentVariables['INFERINT_PACKAGE_TEST_DIR'] = $profile
    $info.EnvironmentVariables['INFERINT_ALPHA_FIXTURES'] = $fixture
    $info.EnvironmentVariables['INFERINT_ALPHA_PHASE'] = [string]$phase
    $info.EnvironmentVariables['INFERINT_ALPHA_PORT'] = [string]$Port
    $info.EnvironmentVariables['TEMP'] = Join-Path $profile 'temp'
    $info.EnvironmentVariables['TMP'] = Join-Path $profile 'temp'
    $process = [Diagnostics.Process]::new()
    $process.StartInfo = $info
    if (-not $process.Start()) { throw 'Could not launch the packaged alpha.' }
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    if (-not $process.WaitForExit(600000)) {
        # Only this test process and its children are stopped; never name-match servers.
        & "$env:SystemRoot\System32\taskkill.exe" /PID $process.Id /T /F | Out-Null
        throw 'Alpha test timed out; its process tree was stopped.'
    }
    [IO.File]::WriteAllText((Join-Path $root "phase-$phase.stdout.log"), $stdout.GetAwaiter().GetResult())
    [IO.File]::WriteAllText((Join-Path $root "phase-$phase.stderr.log"), $stderr.GetAwaiter().GetResult())
    if ($process.ExitCode -ne 0) { throw "Alpha phase $phase failed; see $root" }
    $receipt = Get-Content -LiteralPath (Join-Path $profile "alpha-onboarding-$phase.json") -Raw | ConvertFrom-Json
    if (-not $receipt.passed -or -not $receipt.realInference -or -not $receipt.packaged -or -not $receipt.noDeveloperPath) { throw "Incomplete alpha phase $phase receipt." }
    if ($phase -eq 2 -and (-not $receipt.savedReplyRetained -or -not $receipt.newReplyAfterRestart)) { throw 'Restart did not preserve the saved reply and complete a new reply.' }
    Write-Host "Passed alpha phase $phase."
}
Write-Host "Saved acceptance evidence in $root. This is a test on this host, not cross-machine certification."
