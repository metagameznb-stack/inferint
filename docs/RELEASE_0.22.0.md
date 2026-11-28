# Inferint 0.22.0 — skills, hosted MCP and reviewed updates

Repository analysis can now propose instruction-only skills, declarative HTTP adapters and documented hosted MCP endpoints. The resident model still receives a separate, tool-free analysis request containing selected public repository text. It cannot install dependencies, execute repository code, grant permissions or activate a proposal. Existing HTTP capabilities and saved records remain compatible.

## Supported capabilities

| Type | Behavior and permission boundary |
| --- | --- |
| Skill | A newly written workflow with a name, description and up to 12,000 characters of instructions. An approved namespaced `use_skill` tool returns this guidance as untrusted data. It grants no filesystem, command, credential or network access. Existing task permissions still apply. Local skills remain available in deny-network coding tasks. |
| HTTP adapter | Fixed-origin HTTPS GET with fixed path/query mappings. Parameters additionally support numbers, enums, bounds and scalar arrays; query arrays use repeated keys. Arguments remain validated in host code and URLs are bounded. Arbitrary methods, headers, executable code and dynamic hosts are unsupported. |
| Hosted MCP | An explicitly documented public HTTPS origin and fixed endpoint. The user separately authorizes discovery, selects up to eight supported tools, and approves that immutable version. Every invocation then requires approval of the exact remote tool and arguments. Server read-only hints never bypass approval. Local stdio server installation and arbitrary plugin execution remain unsupported. |

The selected model may classify a repository as MCP while proposing a supported HTTP/skill reimplementation of its documented intent. A hosted connection is a distinct choice: Inferint does not certify the remote implementation or replace its code. It must not guess a hosted endpoint from the repository name.

## Use

Open **Capabilities**, inspect a public GitHub repository, select an inference model and analyze the evidence. Inspect the proposed manifest and approve its permissions. Skill instructions appear in the review. HTTP connectors keep the existing reviewed activation flow.

For a hosted MCP proposal, optionally save a bearer credential for the reviewed endpoint, then choose **Discover hosted MCP tools**. Discovery performs initialization and tool listing, not a tool invocation. Unsupported schemas are listed. Select tools, save the selection and review the resulting version for activation. Every tool invocation has a separate native approval prompt. Declining a call pauses an autonomous task once for user input; it does not repeatedly request the same approval in that run.

**Check repository for updates** fetches a new pinned revision into a separate snapshot. The active version and its original evidence remain intact. Analyze the update, review it and activate it explicitly. An unchanged commit consumes no version. Rollback reviews an existing immutable version and does not fetch replacement source automatically. Inspection prioritizes skill definitions and API documentation within the existing bounded selection limits.

## Remote outcome recovery

Before sending an approved MCP invocation, Inferint persists a pending-call record. Lost connections, interrupted responses, unsupported results and tool errors retain a review hold because partial remote effects may have occurred. No automatic replay is allowed. The hold survives restart, hides the affected tools and produces a durable attention banner; the banner stays visible even when inference setup is not approved. A desktop alert is attempted when review becomes necessary.

Inspect remote state, open **Review uncertain MCP outcome**, select the verified outcome and provide a note. Recording this outcome clears the capability hold without replaying the tool. If an autonomous task was interrupted, also reconcile/resume that original task through its existing recovery controls. Verification requirements and accumulated task budgets remain unchanged. A running call cannot be reconciled before the client has stopped. Stopping the client does not prove that the remote server stopped or rolled back its work.

## Protocol and validation scope

- Hosted MCP implements a constrained Streamable HTTP tool subset for protocol versions **2025-11-25** and **2025-06-18**: initialization, initialized notification, bounded/paginated tool listing and explicitly approved tool calls. JSON and bounded SSE responses are supported. TLS host validation, public-IPv4 DNS checks/pinning, no redirects and endpoint-scoped credentials apply to every request.
- Session identity and response IDs are checked; changed tool descriptions/schemas require rediscovery and review. Tools added by a server are not automatically enabled. MCP result support is text only. Sampling, elicitation, roots, subscriptions, background streams, resource fetching, images/binary results, OAuth automation and local stdio servers are unsupported. No server-initiated request is executed. Unsupported protocol behavior fails closed.
- MCP setup/list requests have 10-second request deadlines; tool requests have a 60-second deadline, also bounded by task cancellation/time budgets. Tool arguments are limited to 32,000 bytes and broker request bodies to 32 KiB. Responses remain bounded to 256 KiB. Existing invocation concurrency/rate limits remain in place.
- Supported input schemas include bounded objects/arrays, strings, numbers, integers, booleans, enums and size/numeric bounds, with at most four levels of nesting and 100 schema nodes. Unknown fields and external references are rejected. Known schema dialect labels/defaults are validated as data and do not trigger fetching or permission grants. Manifests are limited to 64 KiB before persistence.
- Credentials remain OS-encrypted outside model/conversation state. MCP credentials bind to the exact origin plus endpoint; HTTP credentials do not inherit a credential saved for another endpoint. Literal credential echoes are redacted. Revocation/rotation cancels in-flight client operations. No user's service credential was used during qualification.

Repository analysis and fresh generation reduce dependency exposure; they do not prove safety. Skills can contain bad advice and remote servers can behave differently from their descriptions. Review destinations, operations and arguments. Existing approved commands still carry their configured account authority; account separation/isolation limits from earlier releases remain unchanged.

## Qualification

The final regression run passed **328/328 tests**, zero skipped. It includes real native executor/isolation checks, skills under deny-network execution, immediate pause after permission decline, dual task/capability recovery after an uncertain MCP operation, schema/credential/metadata guards, and audit-failure handling. A local TLS fixture verifies real HTTP/SSE framing, session/protocol headers and closure of result streams. It uses temporary test certificates without installing them.

Packaged UI fixtures cover skill activation, immutable refresh, explicit MCP tool selection, per-invocation approval, decline without dispatch, immediate/durable uncertainty notices and reconciliation without replay. They also cover legacy HTTP setup/credential handling, coding setup/composer replies and restart/resume. Public GitHub skill inspection and a real numeric-query public HTTP request passed without credentials or remote writes. Package integrity checks match all **78** source files.

The model and hosted MCP provider are simulated in these qualification fixtures. Third-party provider compatibility, live OAuth, arbitrary generated-code safety and real-model interpretation quality are not certified by this release. No new endurance or scoped-account provisioning claim is made. See `qualification-0.22.0` for concrete results and deployment receipts.

Primary references: [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [MCP tools and trust](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [OpenAPI description model](https://spec.openapis.org/oas/v3.1.1.html).
