# Inferint 0.38.0 Windows release

Status: promoted to workspace production on 2026-11-27 after
[strict release acceptance](qualification-0.38.0/release-acceptance.json).
The usual launchers and notification shortcut use 0.38.0 on the next launch.
All production data is backed up and unchanged; 0.36.0 remains the rollback.
See [promotion and backup proof](qualification-0.38.0/production-verification.json).

This increment adds configured setup export/install and backend reproduction
through the existing inference adapter registry. It includes the 0.37.0 installer
work and retains the qualified Chat/Coding, optimization, restore, speech and
vision workflows from 0.36.0.

Local deployment coverage includes llama.cpp, owned Ollama, LM Studio/llmster
and the installed legacy Strata Python/native layout. LM Studio has independent
CPU reproduction and guarded-restart evidence with exact load settings and actual
inference. Strata's 87 GB native graph inventories cleanly and has fixture-based
installation/configuration coverage; a full native migration remains unqualified.
Detection support alone does not establish deployment support. Missing required
deployment hooks or dependencies block a complete export. Shared service bindings
are explicit choices.

Native authenticated layouts, newer Strata application layouts, other backend
deployment hooks, different physical machines and Linux remain open. Resource
admission guards are conservative estimates rather than an OOM guarantee. Model
identity is retained; destination accounts and permissions remain destination-owned.

See [usage and provider limits](CONFIGURED_DEPLOYMENT.md),
[qualification and promotion receipts](qualification-0.38.0/REPORT.md),
and [the deployment lifecycle design](plans/2026-11-27-backend-deployment-adapters.md).
