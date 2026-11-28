> New source increment: local embedding profiles and resumable encrypted vector generations now support opt-in hybrid retrieval. See [semantic increment](memory-semantic-increment.md). Real-model quality/scale and packaged release gates remain open; M2 is in progress and installed 0.23.0 is unchanged.

> New source increment: local Memory Spaces and cited keyword retrieval are implemented; M2 is in progress. See [memory increment](memory-increment.md). Embeddings/hybrid retrieval and their benchmark gates are pending. Installed 0.23.0 is unchanged.

> Current delivery: shared-runtime chat/coding shipped in 0.22.1; web research preview ships in 0.23.0. M0 and M1 remain in progress. See [web release](../../RELEASE_0.23.0.md). Earlier status statements below describe the original design/source increments.

# Inferint capability expansion: full specification set

Research date: **2026-11-15**. Baseline: shipped **Inferint 0.22.0**. Status: **proposed implementation specification, not implemented or benchmark-qualified**. Normative MUST/SHOULD statements below describe the intended implementation. Provider documentation describes external constraints, not guarantees about Inferint.

Execution has started with a source-only foundation increment. **M0 remains in progress; the five requested feature families are not complete.** See the [implementation record and open gates](implementation.md). Every feature must support explicit deactivation and provider replacement, with deployment restrictions taking precedence and no silent fallback.

The next increment implements [encrypted capability request/result queues](queue-increment.md) and persistence-before-acknowledgement in chat and coding execution. It keeps the remaining M0 gates open.

The subsequent increment moves [autonomous coding execution and active checkpoints into the runtime](execution-increment.md). The subsequent [chat increment](chat-increment.md) moves ordinary generation and compression into the same runtime. Unattended services and the remaining M0 gates are still open.

The product goal is to improve understanding of user inputs and usefulness of outputs across web content, defined knowledge topics, images/video, speech and user-selected communication platforms. These capabilities share one permission-controlled task/conversation system; they must not become unrelated bots with separate memories and authority.

## Documents

| Document | Scope |
| --- | --- |
| [Shared runtime and contracts](00-runtime.md) | Input/output envelopes, assets, permissions, provider workers, durable operations, lifecycle, budgets and migration |
| [Web search and browsing](01-web.md) | Search, many-page research, authenticated browser sessions, Cloudflare handoff, Reddit and other social sites |
| [Topic-scoped memory](02-topic-memory.md) | Embeddings, ingestion, hybrid retrieval, provenance, access control, corrections/deletion and model migrations |
| [Vision](03-vision.md) | Digital images, local/web video, webcams, temporal evidence, media processing and model compatibility |
| [Speech](04-speech.md) | Fast/accurate STT and TTS, dictation, voice conversation, interruption, device controls and qualification |
| [Channels and Tailscale remote access](05-channels-and-remote.md) | Discord, Slack, Teams, WhatsApp, Telegram, email, private web UI, background operation and identity |
| [Delivery plan and qualification](06-rollout-and-tests.md) | Milestones, prerequisites, acceptance matrix, benchmarks, rollback, provider gates and open decisions |
| [Research sources](sources.md) | Primary sources, dated findings, access limitations and facts to revalidate before shipping |
| [Machine-readable roadmap](roadmap.json) | Dependencies and release gates for project tracking |

## Principal decisions

1. **Built-in trusted adapters plus reviewed capability descriptors.** The current repository analysis/skill/MCP system remains useful for describing workflows. Browser automation, media decoding, OAuth, binary streams and messaging credentials need host-owned adapters with explicit permissions; arbitrary repository code remains outside the default installation path.
2. **Local-first processing, explicit remote disclosure.** Local embedding, ASR, TTS and vision providers are preferred where qualified. Cloud providers are optional and never silently substituted when a local provider fails or runs out of memory.
3. **One durable runtime.** A separate Inferint runtime owns tasks, jobs, inbox/outbox, assets and credentials. Electron becomes a client of that runtime. This separation is required for reliable channels and remote access when the desktop window is closed.
4. **Evidence is part of the result.** Web answers cite page snapshots; memory answers cite scoped source revisions; image/video answers identify assets, frames/times and coverage; transcripts distinguish partial from final text. Availability of a modality is probed and qualified rather than inferred from an API-compatible endpoint.
5. **Human assistance is exceptional and resumable.** One durable handoff for login/challenges, missing authority or ambiguous remote effects; immediate notice, preserved job identity and one-click return to the pending work. No repeated challenge/approval loops.
6. **Tailscale provides private reachability, not application persistence or blanket authorization.** Background startup, credentials and durable state belong to Inferint. Device connectivity and expiry belong to Tailscale. Application pairing and per-actor grants remain separate.

## Material research findings

- Cloudflare's own crawler documentation says its browser service respects site restrictions and does not defeat challenge systems. Design a real-browser handoff and session reuse, not an “all sites without intervention” promise. [Cloudflare crawler behavior](https://developers.cloudflare.com/browser-run/quick-actions/crawl-endpoint/)
- Reddit requires appropriate approval. Its current registration page announces access removals starting **2027-01-12**, with remaining public API access ending in **March 2027**. Do not design a new product around permanent legacy public API access. [Reddit registration](https://developers.reddit.com/app-registration), [builder policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy)
- Indexed official WhatsApp terms restrict AI-primary functionality and describe EEA/Brazil phone-number exceptions. The direct terms page redirected to a login during research. Treat availability as a region/use-case/provider-review gate and revalidate before any rollout. [Official terms](https://www.whatsapp.com/legal/business-solution-terms/)
- Tailscale Serve is private-tailnet access; Funnel is public exposure. Serve identity headers are not an application login by themselves, and tagged devices may not provide human identity headers. [Serve](https://tailscale.com/docs/features/tailscale-serve)
- New Teams work should use current Teams SDK/Microsoft 365 Agents SDK options, not assume the archived Bot Framework SDK is a maintained foundation. [Teams SDK](https://learn.microsoft.com/en-us/microsoftteams/platform/teams-sdk-overview), [migration notice](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-basics-teams?view=azure-bot-service-4.0)

## Product scope

Initial target: Windows desktop with a normal user account; Linux remains an explicit qualification target. No Docker dependency for the basic desktop path. Optional scoped worker identities retain the existing opt-in setup model. First support owner-controlled/small private installations, then qualify shared/enterprise tenancy separately. Provider registrations, cloud use and paid tiers are chosen by the user. No accounts, subscriptions, public listeners or service identities are created by this planning exercise.

Numeric limits and latency/quality figures in the specs are **initial launch targets/default budgets**. They require measurements on the declared hardware, languages, models and provider versions. They are not published vendor performance estimates reused as Inferint results.
