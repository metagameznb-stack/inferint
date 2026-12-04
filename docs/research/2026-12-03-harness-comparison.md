# Hermes, OpenClaw, NemoClaw and Pi: useful gaps for Inferint

Researched 2026-12-03 against Inferint source commit
`1570f74ec0765755a73be21b52ad87359e8c2a01`. This compares documented upstream
capabilities with inspected Inferint source. It does not benchmark or certify
those projects, and it does not treat a catalog entry as a working feature.
Inferint's installed product is still 0.54.3; its newer source improvements count
as implemented here, with installation status kept separate.

## Recommendation

Keep Inferint's existing harness. Add a common action/tool contract, input
steering, efficient skill/tool discovery, and scoped recall with reviewed
workflow learning first. Add user automations, one real messaging adapter and
bounded child agents after that foundation. Treat OpenShell as an optional
execution-provider investigation, rather than a replacement for the desktop app.

The [implementation plan](../plans/2026-12-03-harness-capability-expansion.md)
defines milestones, dependencies, acceptance tests and stopping points. No
runtime changes or upstream installations were made for this research.

## Which projects were examined

| Project | Actual role | Snapshot examined |
| --- | --- | --- |
| [Hermes Agent](https://github.com/NousResearch/hermes-agent) | Agent with memory/skill learning, tools, automation and messaging | `e599ea131cec22ce8285608bb4482c0bd7553ae2` |
| [OpenClaw](https://github.com/openclaw/openclaw) | Gateway, channels, agent routing, device clients and agent runtimes | `0ffd4749b300694bc6f78bf3e519346e983527ad` |
| [NemoClaw](https://github.com/NVIDIA/NemoClaw) | Reference deployment/security stack around supported agents and OpenShell | main/v0 `9cb4264565a401d82701bd98d50dc54152884f58`; v1 head `7b93b56dfe019213106c6a9d231055b8dec0a718` |
| [Pi](https://github.com/earendil-works/pi) | Extensible agent toolkit, CLI, SDK and subprocess protocol | `a7e0c8ec32990ed89fb6941075cd6999342213ff` |

The requested `badlogic/pi-mono` repository redirects to `earendil-works/pi`.
Pi's README explicitly leaves built-in subagents and plan mode out of its core;
extensions can supply additional behavior. Do not credit Pi with all OpenClaw
features merely because OpenClaw uses its ecosystem.

NemoClaw is not a fourth independent general-purpose agent. Its current docs
distinguish v0/main from v1 Agent Configs, with deployment moving toward YAML
plan/apply and a CLI/SDK. The documentation describes an ongoing transition,
not universal feature parity between those lines. Any future adapter must pin
one compatible CLI, schema, image and OpenShell version. See the
[versioned product guidance](https://docs.nvidia.com/nemoclaw/v0/user-guide/openclaw/home)
and [v1 first deployment](https://github.com/NVIDIA/NemoClaw/blob/7b93b56dfe019213106c6a9d231055b8dec0a718/docs/get-started/first-deployment.md).

## Comparison and proposed response

| Capability | Upstream evidence | Inferint today | Useful change |
| --- | --- | --- | --- |
| Learned reusable procedures | Hermes [skills](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/skills.md) and [memory](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/memory.md) | Versioned instruction-only skill connectors and optimization reviews exist; no general experience-to-skill learning loop | Propose a skill from a verified workflow; review, version, evaluate and roll back it |
| Standard skill packages and progressive disclosure | Pi [skills](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/skills.md) and [packages](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/packages.md) | Skills are bounded instruction manifests with a `use_skill` tool; no general directory-based Agent Skills loader | Import standard metadata, instructions and bounded reference files; keep executable permissions separate |
| Deferred tool discovery | Hermes [Tool Search](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/tool-search.md), OpenClaw [Tool Search](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/tools/tool-search.md) | Approved connector tools are returned as a full list | Search/describe approved tools on demand; qualify behavior with small local models |
| Cross-session recall | OpenClaw [session search](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/concepts/session-search.md), Hermes memory docs | Memory Spaces and project retrieval exist; `cap_conversation_search` explicitly searches only the current conversation | Add an opt-in index over selected conversations/projects, with exact message provenance |
| Steering and queued follow-ups | Pi [interactive usage](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/usage.md), OpenClaw [steering boundaries](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/concepts/queue-steering.md) | Stop, blocked-task answers and durable resume exist; ordinary dispatch rejects a busy conversation | Let a correction wait for a safe runtime boundary; separately queue the next task |
| General user automations | Hermes [cron](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/cron.md), OpenClaw [automations](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/automation/cron-jobs.md) | Fixed maintenance/repair schedules and optimization reviews exist | Add reviewed reminders, reports and checks, with durable run/delivery records |
| Real messaging channels | OpenClaw [Telegram](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/channels/telegram.md), Hermes gateway documentation/README | Telegram, Discord, Slack, email, Teams and WhatsApp are catalog entries without providers; the browser portal works | Implement one shared channel interface and Telegram private messages first |
| Background child agents | Hermes [delegation](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/delegation.md), OpenClaw [subagents](https://github.com/openclaw/openclaw/blob/0ffd4749b300694bc6f78bf3e519346e983527ad/docs/tools/subagents.md) | Durable task execution and worktrees exist; no general child-agent orchestration | Start with one read-only child, shared budgets, resource admission and parent-linked results |
| Conversation trees | Pi [sessions](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/sessions.md) | Restoring a saved point already creates a new conversation; no arbitrary-message tree/picker | Extend existing restore provenance into a branch timeline; never replay external tools |
| Semantic diagnostics after edits | Hermes [LSP](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/lsp.md) | JS/TS and Python source mapping, related-change search and explicit checks exist; no general language-server diagnostics service | Optional project-scoped TS/Python diagnostics using approved server recipes |
| Embedding the harness in other clients | Pi [RPC](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/rpc.md)/[SDK](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/sdk.md), Hermes [ACP](https://github.com/NousResearch/hermes-agent/blob/e599ea131cec22ce8285608bb4482c0bd7553ae2/website/docs/user-guide/features/acp.md) | Electron IPC, a utility-process protocol and authenticated browser RPC exist; no stable external agent SDK/ACP server | Publish a narrow versioned contract; add a headless client and then an ACP adapter |
| Extensible lifecycle hooks | Pi [extensions](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/extensions.md) | Declarative HTTP, hosted MCP and instruction skills exist; no broad plugin SDK | Use typed internal hooks first, then isolated/pinned external providers; avoid arbitrary in-process plugins |
| Tool pipelines with small model-visible results | Pi [codemode](https://github.com/earendil-works/pi/blob/a7e0c8ec32990ed89fb6941075cd6999342213ff/packages/coding-agent/docs/codemode.md) | Approved coding scripts can process data, but there is no generic sandboxed tool-orchestration language | Consider a declarative bounded batch interface after tool contracts; defer a JavaScript runtime |
| Fine-grained sandbox egress and secret substitution | NemoClaw [network approvals](https://github.com/NVIDIA/NemoClaw/blob/9cb4264565a401d82701bd98d50dc54152884f58/docs/network-policy/approve-network-requests.mdx), [credential custody](https://github.com/NVIDIA/NemoClaw/blob/9cb4264565a401d82701bd98d50dc54152884f58/docs/security/credential-storage.mdx) | OS-protected connector credentials and explicit execution policies exist; isolated workers currently require denied network | Investigate brokered per-destination access and optional OpenShell workers; do not claim a native Windows equivalent |
| Repeatable declarative agent deployments | NemoClaw Agent Configs and [multi-agent manifest](https://github.com/NVIDIA/NemoClaw/blob/9cb4264565a401d82701bd98d50dc54152884f58/docs/inference/declarative-agents-manifest.mdx) | Inferint already inventories, packages, reviews and reinstalls configured deployments | Extend that manifest with new optional components; avoid building another installer |

## Source evidence inside Inferint

- [Capability kinds](../../src/capabilities/kinds.cjs) define instruction-only
  skills; [registry](../../src/capabilities/registry.cjs) already supplies
  versioning, activation, tool validation and hosted-MCP uncertainty handling.
- [Runtime catalog](../../src/runtime/catalog.cjs) declares messaging families,
  but its implemented providers do not include a channel provider.
- [Care scheduler](../../src/availability/care.cjs) supports fixed maintenance
  and repair kinds, while [optimization review](../../src/optimization/review-scheduler.cjs)
  serves a separate tuning purpose. Neither is a general personal-task scheduler.
- [Grounding tools](../../src/chat/grounding.cjs) restrict conversation search
  to the current chat. [Memory service](../../src/memory/service.cjs) already
  has FTS5 source indexing; [project memory](../../src/projects/memory/service.cjs)
  supplies scope, freshness, embeddings and resource deferral to reuse.
- [Prompt router](../../src/tasks/prompt-router.cjs) and
  [chat dispatch](../../src/main.cjs) reject ordinary busy-conversation dispatch.
  [Runtime execution](../../src/runtime/execution-service.cjs) and
  [delivery queue](../../src/runtime/queue.cjs) are useful durable foundations,
  not proof that user steering or general background jobs already exist.
- [Session restore](../../src/sessions/service.cjs) already creates a new chat
  from a saved point. [Project source map](../../src/projects/code/service.cjs)
  is not a substitute for a language-server diagnostic engine.
- [Execution policy](../../src/execution/policy.cjs) distinguishes current-user,
  scoped-account and supported isolation paths; it accepts network inheritance
  or denial, not an arbitrary-domain sandbox allowlist.
- [Remote catalog](../../src/remote/actions.cjs) still derives some families from
  preload prefixes. Replace that mechanism before expanding clients/providers.

## What should not be rebuilt or copied blindly

Inferint already has a universal multimodal composer, a working browser portal,
versioned standing instructions, project planning/checks, source retrieval,
conversation recovery, controlled native snapshots and configured deployment.
Those are foundations for this work, not gaps to implement again.

The reviewed upstream documentation does not establish feature-for-feature
equivalence to Inferint's native inference-server controls, model/hardware
resource admission or optimization experiments. Preserve that product focus.
No claim is made that Inferint outperforms these projects on agent tasks.

Do not adopt unrestricted self-editing of approved skills, implicit access to
every historical chat, automatic cloud failover or a second primary-model picker
in mobile clients. Those would change existing product decisions. An optional
learning layer should propose evidence-backed changes rather than grant itself
new tools or rewrite the harness.

NemoClaw's published [prerequisites](https://github.com/NVIDIA/NemoClaw/blob/9cb4264565a401d82701bd98d50dc54152884f58/docs/get-started/prerequisites.mdx)
add a container/OpenShell footprint, with Windows deployment using its documented
WSL preparation. Its [trust-boundary reference](https://github.com/NVIDIA/NemoClaw/blob/9cb4264565a401d82701bd98d50dc54152884f58/docs/security/tcb-boundary.mdx)
also distinguishes operator/control-plane trust from mutable agent state. This
is a useful optional backend, not a zero-cost switch for every Inferint user.

## Research limitations

Selected official repositories and documentation were read through the GitHub
connector, with official sites used to check project identity, standards and
NemoClaw's version transition. Feature statements are upstream-documented unless
an Inferint implementation is explicitly cited. README popularity and marketing
claims were not used as evidence of quality or security.

Upstream code was not installed or executed; competitor model quality, latency,
security, physical mobile behavior and every plugin were not evaluated. The
comparison is a prioritized engineering inventory, not an exhaustive product
certification. Documentation links are pinned where a source snapshot was used.
