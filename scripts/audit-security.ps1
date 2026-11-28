$ErrorActionPreference='Stop'
$auditRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $auditRoot
$auditOutput=Join-Path $auditRoot 'docs/security-audit-0.35.0-2026-11-20'
$env:TEMP=Join-Path $auditRoot '.cache/security-audit-temp'
$env:TMP=$env:TEMP
$env:NODE_PATH=Join-Path $auditRoot 'node_modules'
New-Item -ItemType Directory -Force $env:TEMP,$auditOutput | Out-Null
$auditFiles=@('test/core.test.cjs','test/bundles.test.cjs','test/capabilities.test.cjs','test/capability-kinds.test.cjs','test/capability-transport.test.cjs','test/capability-runtime.test.cjs','test/runtime-assets.test.cjs','test/runtime-queue.test.cjs','test/runtime-connectors.test.cjs','test/native-worker.test.cjs','test/plan-hardening.test.cjs','test/web-network.test.cjs','test/web-helper.test.cjs','test/camera.test.cjs','test/visual-voice.test.cjs','test/runtime-chat.test.cjs','test/component-logging.test.cjs','test/observability.test.cjs')
& node.exe --test --test-concurrency=2 @auditFiles *> (Join-Path $auditOutput 'security-tests.log')
$auditExit=$LASTEXITCODE
Get-Content (Join-Path $auditOutput 'security-tests.log') -Tail 18
exit $auditExit
