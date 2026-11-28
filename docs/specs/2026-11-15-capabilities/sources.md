# Research sources and evidence register

Research date: **2026-11-15**. Primary documentation only. Findings below describe external constraints; architectures, limits and release targets elsewhere are proposed Inferint decisions. Links can change. Reopen them during implementation and before release; record the exact version/date then. No source establishes that Inferint has already passed a benchmark or obtained platform approval.

## Web

| Source | Relevance / verification note |
| --- | --- |
| [Cloudflare Crawl](https://developers.cloudflare.com/browser-run/quick-actions/crawl-endpoint/) | Official crawler restrictions; challenge handling cannot be promised universally. Earlier browser-rendering URL redirects here. |
| [Cloudflare challenge troubleshooting](https://developers.cloudflare.com/cloudflare-challenges/troubleshooting/) | Challenge failures and supported troubleshooting; not an authorization to bypass site controls. |
| [Playwright authentication](https://playwright.dev/docs/auth) | Sensitive persisted browser authentication and session-state limitations. |
| [Brave Search API](https://api-dashboard.search.brave.com/app/documentation/web-search) | Candidate search contract; verify current pricing, rights and quotas during setup. |
| [SearXNG documentation](https://docs.searxng.org/) | Optional self-hosted search aggregation; upstream availability still matters. |
| [Reddit Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy) | Current policy page, updated October 2026; approved-access requirement. Do not confuse with older moderation-bot guidance. |
| [Reddit app registration](https://developers.reddit.com/app-registration) | Announced January/March 2027 API transition; implementation must select the then-supported approved route. |
| [Reddit developer terms](https://redditinc.com/policies/developer-terms) | Commercial/data usage review, distinct from technical API reachability. |
| [Reddit modernization announcement](https://redditinc.com/news/modernizing-reddits-infrastructure-and-moderation-tools) | Context for platform transition; not proof a particular Inferint integration is approved. |

## Topic memory

| Source | Relevance / verification note |
| --- | --- |
| [SQLite FTS5](https://sqlite.org/fts5.html) | Lexical retrieval and ranking foundation. |
| [Sentence Transformers semantic search](https://sbert.net/examples/sentence_transformer/applications/semantic-search/README.html) | Query/document encoding distinctions; retrieval behavior depends on the chosen model. |
| [BGE small English v1.5 model card](https://huggingface.co/BAAI/bge-small-en-v1.5) | Candidate English embedding dimensions, input limit and license. |
| [Qwen3 Embedding 0.6B model card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) | Candidate multilingual model and configurable output dimensions. Vendor quality claims need local evaluation. |
| [Qdrant multitenancy](https://qdrant.tech/documentation/manage-data/multitenancy/) | Optional scale backend; does not replace application ACL checks. |
| [Qdrant hybrid queries](https://qdrant.tech/documentation/search/hybrid-queries/) | Candidate fusion/reranking facilities; native distribution remains a packaging gate. |

## Vision and devices

| Source | Relevance / verification note |
| --- | --- |
| [Qwen3-VL 4B model card](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct) | Candidate visual model; runtime support and local performance remain separate. |
| [llama.cpp multimodal documentation](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md) | Current libmtmd/model-projector integration; pin commit/model pair during qualification. |
| [FFmpeg protocols](https://ffmpeg.org/ffmpeg-protocols.html) | Decoder protocol controls. Filesystem/network containment beyond these controls is an Inferint engineering requirement. |
| [Electron session API](https://www.electronjs.org/docs/latest/api/session) | Device permission request/check hooks. |
| [getUserMedia reference](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) | Web device access permissions and secure-context constraints. |
| [YouTube captions download](https://developers.google.com/youtube/data/reference/rest/v3/captions/download) | Requires permission to edit the video; cannot be assumed a general public transcript endpoint. |

## Speech

| Source | Relevance / verification note |
| --- | --- |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | Candidate local ASR runtime; example streaming is not a complete production voice controller. |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) | Optional CTranslate2 ASR route; accelerator requirements must be pinned. |
| [sherpa-onnx](https://k2-fsa.github.io/sherpa/onnx/index.html) | Local streaming ASR/TTS/VAD options; individual model licenses differ. |
| [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) | Candidate TTS weights; associated phonemizer/code/voice dependencies need separate inventory. |
| [Current Piper engine](https://github.com/OHF-Voice/piper1-gpl) | GPL engine; do not assume historical Piper licensing covers current builds or voice packs. |

## Platforms

| Source | Relevance / verification note |
| --- | --- |
| [Telegram Bot API](https://core.telegram.org/bots/api) | Update lifecycle, transport modes, webhook secret and bounded retention. |
| [Discord Gateway](https://docs.discord.com/developers/events/gateway) | Intents, heartbeat and reconnect/resume semantics. |
| [Discord interactions](https://docs.discord.com/developers/interactions/receiving-and-responding) | Initial acknowledgement and interaction-token lifetime. |
| [Slack Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/) | Outbound transport, envelope acknowledgement and Marketplace limitation. |
| [Slack Events API](https://docs.slack.dev/apis/events-api/) | Alternative callback delivery and retries. |
| [Slack rate limits](https://docs.slack.dev/apis/web-api/rate-limits/) | Per-method/workspace behavior; do not freeze old historical limits. |
| [Teams SDK](https://learn.microsoft.com/en-us/microsoftteams/platform/teams-sdk-overview) | Current Teams development option; page updated November 2026. |
| [Microsoft 365 Agents SDK](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/) | Candidate cross-channel alternative. |
| [Bot Framework support notice](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-basics-teams?view=azure-bot-service-4.0) | Archived SDK/support status; not a claim that all Azure bot infrastructure ended. |
| [WhatsApp Business Solution Terms](https://www.whatsapp.com/legal/business-solution-terms/) | **Access limitation:** direct open redirected to login. Indexed official March 2026 text described AI-primary restrictions and regional exceptions. Eligibility must be rechecked with accessible current terms/provider review; no definitive launch authorization inferred. |
| [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) | OAuth sensitivity/restriction categories and distribution review implications. |
| [Gmail push](https://developers.google.com/workspace/gmail/api/guides/push) | Pub/Sub, watch renewal and history reconciliation. |
| [Graph subscriptions](https://learn.microsoft.com/en-us/graph/api/resources/subscription?view=graph-rest-1.0) | Resource-specific subscription lifetimes and renewal. |
| [Graph notification lifecycle](https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events) | Reauthorization, missed notifications and removed subscriptions. |

## Remote access and lifecycle

| Source | Relevance / verification note |
| --- | --- |
| [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) | Private exposure, proxy identity behavior and tagged-device caveat. |
| [Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve) | Background configuration behavior; distinct from starting Inferint. |
| [Tailscale unattended](https://tailscale.com/docs/how-to/run-unattended) | Connectivity without interactive login on supported platforms. |
| [Tailscale grants](https://tailscale.com/docs/features/access-control/grants) | Tailnet access policy; Inferint application authorization remains separate. |
| [Tailscale auth keys](https://tailscale.com/docs/features/access-control/auth-keys) | Enrollment credential lifecycle. |
| [Tailscale key expiry](https://tailscale.com/docs/features/access-control/key-expiry) | Device expiry and tagged-device defaults. |
| [Windows service accounts](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts) | Service identity/profile constraints and least-privilege deployment. |
| [systemd service reference](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html) | Linux supervision candidate; logout/linger behavior needs a separately qualified setup path. |

## Uncertainties and engineering inferences

- Exact provider costs, model availability, social-site access, quotas and commercial distribution approvals are intentionally not assumed permanent.
- Browser session reuse can reduce handoffs; it does not establish guaranteed access to challenged content. Network control must cover browser subresources and workers, not only model-issued URLs.
- A dedicated runtime and application authentication are proposed conclusions from lifecycle/threat analysis, not features Tailscale automatically adds to Inferint.
- Embedding similarity does not establish truth, permission or durable personal memory. Topic provenance, audience checks and deletion are application responsibilities.
- Vision model cards do not certify every compatible API endpoint. Speech quality claims do not establish local hardware latency. Qualification is required for every shipped profile.
- WhatsApp numeric conversation windows, exact webhook recipes and regional eligibility need a dedicated current-documentation spike. This specification freezes neither unverified details nor a promised launch.
