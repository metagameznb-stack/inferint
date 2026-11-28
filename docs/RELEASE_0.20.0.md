# Inferint 0.20.0 — repository capability proposals

The first capability infrastructure milestone is implemented: public GitHub repository inspection, analysis by the user's selected inference model, versioned local proposals and permission-reviewed declarative HTTP GET connectors. This is not a general executable plugin installer or full third-party MCP/skill runtime.

## Use

Enable advanced features, open **Capabilities**, enter a public `https://github.com/owner/repository` URL and choose **Inspect repository**. Inferint pins the current default-branch commit and fetches selected bounded text files through GitHub's API. It neither clones the repository nor runs its installation, build or source code. Expand the inspected files to examine the evidence.

Select an inference endpoint/model and choose **Analyze with selected model**. A confirmation names the inference endpoint receiving the public source text. Analysis uses a separate request without conversation history, credentials or tools. The model classifies the repository, explains its interpretation, cites supplied files and may propose a constrained HTTP manifest. Malformed JSON, invented file citations and unsupported manifest fields cannot activate an extension. Analysis failure leaves the saved inspection available to retry. Unsupported skill, MCP and executable proposals remain inert.

Review the generated manifest, optionally edit and save a new version, then choose **Review permissions and activate**. An OS-native Inferint confirmation identifies the exact origin, version, paths, argument mappings and authentication. The manifest contains data, not executable code. Activation is tied to that artifact's hash and local host/account. Edits create a separate version and do not replace the active version. Saved versions can be reviewed explicitly for rollback. Disable revokes access and cancels in-flight requests; it persists across restart.

Active connectors are available in advanced chat and autonomous coding. Coding tasks that deny network access neither expose nor execute connector tools. Returned data is labeled untrusted and remains subject to the existing loop, action and task controls. Connector results do not satisfy coding completion criteria; configured verification must still pass.

## Enforced version 1 limits

- Public GitHub source only; no private credentials, arbitrary Git servers, archive extraction, repository execution or dependency installation. At most 12 selected files, 64 KiB per file and 128 KiB total. Links, submodules, hidden/secret paths and large files are excluded; truncated trees fail closed. Coverage is partial and is displayed as such. Git blob hashes are verified against the pinned tree.
- At most 8 HTTP tools per manifest, 12 string/integer/boolean parameters per tool. Fixed GET paths and fixed query-key mappings; no dynamic hosts, headers, shell, local files or imports. Unsaved manifest edits must be saved before permission review.
- Exact public HTTPS origin on port 443. DNS is checked on every request and pinned to a public IPv4 address while preserving TLS host validation. Private, loopback, link-local, reserved and IPv6 destinations are unsupported. No redirects, cookies or proxy credentials. Responses allow JSON/plain text, are bounded to 256 KiB and time out after 10 seconds. The broker permits 2 concurrent calls and 30 starts per minute per Inferint instance.
- Optional bearer credentials use OS encryption, live separately from conversation state and are bound to the connector's exact approved origin. Changing origin cannot reuse the old credential. Credentials are not placed in model schemas, analysis messages or audit records; literal echoes in responses are redacted. Removing/rotating a credential cancels its in-flight requests. OAuth and API-specific authentication flows are not implemented.
- Registry limit 100 entries and 50 immutable versions per entry. Automatic upstream updates, removal/archive management, signed distribution, remote MCP servers and arbitrary generated-code execution remain future milestones.

GET is not proof that an operation is harmless: some services implement side effects through GET, and arguments may contain sensitive data. A user must review both the destination and exposed operations. Repository text and model-generated tool descriptions can contain prompt injection. Fresh generation and tests do not prove that a connector is safe. The code-enforced permission boundary limits authority; it does not certify a repository, endpoint or model judgment. Existing normal-account command and experimental isolation limitations remain unchanged.

## Verification

Evidence under `qualification-0.20.0` includes the final full regression log, 72-file archive/source integrity check, packaged capability UI, coding setup/composer regression, restart/reply regression, public GitHub inspection and an actual read-only public API request through the connector broker.

The capability UI test uses simulated repository/model responses but the real renderer, registry, permission lifecycle and Windows encryption of a fake credential. It verifies inert hostile markup, cancelled activation, explicit approval, schema-checked requests and durable disable. The autonomous executor test exercises a connector response followed by real file creation and command verification; another test refuses connector use under deny-network isolation. Security fixtures cover URL/path/DNS restrictions, redirect/response limits, stale approvals, invented citations, credential scope, cancellation races, polling budgets and reviewed rollback.

No user's service credentials were used and no remote writes were performed. Resident-model interpretation quality has not been qualified against real models in this release; no inference server was running for that holdout. Model behavior can require retry or manual correction of a proposed manifest. This release makes no new multi-hour endurance or scoped-account lifecycle claim.

An initial broad regression run encountered a missing temporary Git review directory in the lost-receipt fixture. The final suite and focused recheck are recorded separately; this is not evidence of a proven root cause for that initial filesystem failure.

Primary references: [MCP tool trust and user controls](https://modelcontextprotocol.io/specification/2025-11-25/server/tools), [MCP security guidance](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices), [GitHub Git trees API](https://docs.github.com/en/rest/git/trees), [GitHub Git blobs API](https://docs.github.com/en/rest/git/blobs).
