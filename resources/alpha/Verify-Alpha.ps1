param([string]$PackageRoot = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PackageRoot).Path.TrimEnd('\')
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked package root is not allowed.' }
$all = @(Get-ChildItem -LiteralPath $root -Recurse -Force)
if (@($all | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count) { throw 'Linked package paths are not allowed.' }
$manifestPath = Join-Path $root 'package-manifest.json'
$expectedManifestHash = ((Get-Content -LiteralPath ($manifestPath + '.sha256') -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash -ne $expectedManifestHash) { throw 'Package inventory checksum failed.' }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.schema -ne 'inferint.alpha-package/1') { throw 'Unknown package inventory.' }
$seen = @{}
foreach ($entry in $manifest.files) {
    if (-not $entry.path -or $entry.path -match '(^|/)\.\.?(/|$)|[\\:]|[. ](/|$)|(^|/)(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|/|$)' -or $entry.path.StartsWith('/')) { throw 'Unsafe package path.' }
    if ($entry.sha256 -notmatch '^[a-f0-9]{64}$' -or $entry.bytes -lt 0) { throw 'Invalid package fingerprint.' }
    $file = [IO.Path]::GetFullPath((Join-Path $root $entry.path))
    if (-not $file.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Package path escapes root.' }
    if ($seen.ContainsKey($entry.path)) { throw 'Duplicate inventory entry.' }
    $seen[$entry.path] = $true
    $item = Get-Item -LiteralPath $file
    if ($item.PSIsContainer -or $item.Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $entry.sha256) { throw ('Damaged or missing file: ' + $entry.path) }
}
$payload = @($all | Where-Object { -not $_.PSIsContainer -and $_.FullName -ne $manifestPath -and $_.FullName -ne ($manifestPath + '.sha256') })
if ($payload.Count -ne $seen.Count) { throw 'Unexpected package files.' }
Write-Host ('Verified ' + $seen.Count + ' files. Checksums detect corruption; they are not a publisher signature.')
