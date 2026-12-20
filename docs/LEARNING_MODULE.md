# Modular learning framework

Status: integrated into the desktop composition root through
[`runtime.cjs`](../src/learning/runtime.cjs) and owner-only desktop routes.
See [Learning runtime](LEARNING_RUNTIME.md) for the user flow, persistence and
qualification boundaries. Importing the domain library alone still starts no
model, scheduler, database or listener.

The library supports reviewed personal/project lessons, corrections, forgetting,
bounded reference snapshots, optional model extraction, inactive skill export and
receipt-backed outcome records. It uses existing host services through ports.
The underlying inference model is unchanged.

## Modules and integration boundaries

| Module                               | Responsibility                                           | Host dependencies                                         |
| ------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------- |
| `src/learning/contracts.cjs`         | Bounded lesson, scope and revision contracts             | Node built-ins                                            |
| `src/learning/service.cjs`           | Propose, review, correct, forget and inspect             | Repository, authorization, provenance, scanning           |
| `src/learning/sqlite-repository.cjs` | Atomic encrypted records and revision history            | Existing SQLite connection, transaction, seal/open codecs |
| `src/learning/retrieval.cjs`         | Lexical selection, snapshots and generation fingerprints | Records supplied by the service                           |
| `src/learning/extractor.cjs`         | Opt-in, tool-free model-to-proposal batch                | Approved model callback and opt-in callback               |
| `src/learning/skill-bridge.cjs`      | Serialize a procedure as an inactive instruction skill   | None; no registry mutation                                |
| `src/learning/outcomes.cjs`          | Record observed results for the exact lesson used        | Host-owned run/check receipts                             |
| `src/learning/index.cjs`             | Public exports                                           | Module definitions only                                   |

The domain service is independent of Electron, the desktop renderer, model SDKs,
the current Memory Spaces implementation and filesystem paths. A different
repository can implement the same port. Retrieval and model extraction can be
replaced without changing the lesson lifecycle.

## 1. Compose protected storage

The application host lazily installs schema version 1 in
`<profile>/learning/learning.sqlite`, in one transaction. Its sealed records use
the existing OS-protected SecretStorage with record identity binding. Newer
schema versions fail closed. This isolates the module from the capability worker's
schema and permits replacing its storage port independently.

`SqliteLearningRepository.install` remains explicit and reusable. The following
example shows an alternative host using an existing RuntimeStore transaction
and codec; it is not the desktop composition's database ownership arrangement.

```js
const {
  LearningService,
  SqliteLearningRepository,
  createExtractor,
  LearningOutcomes,
} = require("./learning/index.cjs");

// Inside an alternative host's runtime migration transaction:
SqliteLearningRepository.install(runtime.db);

const repository = new SqliteLearningRepository({
  db: runtime.db,
  transaction: runtime.transaction.bind(runtime),
  seal: (value, key) => runtime.queue.seal(value, "learning:" + key),
  open: (value, key) => runtime.queue.open(value, "learning:" + key),
});
```

Every write and its history row share a transaction. Corrections supersede the
old accepted record and accept the new one atomically. Missing protected keys
stop writes. The SQL adapter does not offer a plaintext fallback.

## 2. Supply request-bound host policy and provenance

Construct the lightweight service with the shared repository and trusted ports.
The host must derive scope from the authenticated request, project selection and
memory settings. Do not accept owner identity or scope from a model response.
Use a request-bound service/closures rather than mutable global route state.

```js
const learning = new LearningService({
  repository,
  authorize: (action, scope, binding) => hostPolicy(action, scope, binding),
  sources: {
    resolve: (reference, scope) => resolveEligibleSource(reference, scope),
  },
  scan: (candidate, scope) => scanCandidate(candidate, scope),
});
```

`hostPolicy`, `resolveEligibleSource` and `scanCandidate` above are integration
ports to implement, not new existing Inferint APIs.

- `authorize(action, scope, binding)` must return literal `true` or deny/throw.
  Mutations carry the candidate digests or `{id, expectedRevision}` review
  binding. Check the actual approval against that binding. Actions are `propose`,
  `review`, `forget`, `revive`, `read`, `inspect`, `extract`, `export-skill` and
  `record-outcome`. Preserve existing permission revocation and source selections.
- `sources.resolve({id, revision, hash}, scope)` returns a host record with those
  exact identifiers, `ownerId`, `projectId` (or null), `eligible: true`, `kind`
  and, for extraction, bounded `text`. User-message sources additionally need
  `role: 'user'`; task sources need `kind: 'verified-task', verified: true` based
  on actual host verification evidence. The model cannot attest verification.
  Preferences require user-message evidence. Assistant messages, arbitrary web
  documents, tool text and excluded sources cannot become user preferences.
- `scan(candidate, scope)` returns literal `true` only after admission checks.
  Reuse the existing skills security scanner and add the host's memory/credential
  rules. Heuristic scanning is not a proof of safe content.

All three ports, storage methods and transaction bodies are synchronous. The
model callback alone is asynchronous. Never hold a SQLite transaction across a
model request. Returned promises from synchronous policy/source/scan checks fail
closed. Model output is revalidated after generation.

## 3. Wire the explicit lesson lifecycle first

```js
const scope = { ownerId: "local-owner", projectId: "project-a" };
const proposal = learning.propose(
  {
    kind: "fact",
    key: "test-command",
    text: "Use the already approved project test recipe.",
    scope,
    source: { id: "user-message-id", revision: 1, hash: sourceHash },
  },
  scope,
).entry;

// Call only after the host has reviewed this exact proposal and revision.
const accepted = learning.accept(
  {
    id: proposal.id,
    expectedRevision: proposal.revision,
  },
  scope,
);
```

Kinds are `preference`, `fact` and `procedure`. Re-proposing the same key with
changed text creates a pending correction bound to the current accepted record.
The old lesson remains available until correction approval. A competing or stale
correction requires a new review; reject its pending proposal before re-proposing.
`reject`, `forget`, `list` and `history` support the desktop review interface.

Forgetting tombstones every currently known record in the same owner/project,
kind and key family, including pending corrections. Public history no longer
returns forgotten text. Relearning that family needs a new proposal plus explicit
`revive: true` and separate `revive` authorization. This prevents late extraction
from silently restoring a forgotten lesson. Tombstones survive restart.

Encrypted revision history, SQLite/WAL remnants, backups, exports and already
rendered conversation text may still contain older content. Forgetting controls
future module retrieval; it is not secure erasure or revocation of independent
exported copies. The module does not implement backup/restore merge policy.

## 4. Integrate snapshots at task admission and safe boundaries

```js
const snapshot = learning.snapshot(scope, {
  query: taskObjective,
  maxChars: 8000,
});
// Render as attributed reference data, separate from trusted permissions.
// Record snapshot.entries' ids and revisions against this run.
learning.validateSnapshot(snapshot, scope); // Recheck at a safe boundary.
```

Snapshots are reference-only data, not tool declarations or execution authority.
Personal entries can appear in the same owner's project; project entries never
appear in a different project. A project-specific lesson takes precedence over
a personal lesson with the same kind/key. Source access and revisions are rechecked. Changed
accepted lessons, exclusions and forgetting invalidate the snapshot generation.
The host refreshes at a safe boundary instead of rewriting a stable prompt prefix
every tool round. Already supplied model context cannot be recalled retroactively.

The initial retriever is deterministic lexical matching, not an embedding service.
`maxChars` budgets serialized entry content/metadata, excluding the small envelope;
it is not a token estimate. Whole entries are omitted when they do not fit. An
embedding/vector adapter can be added later and must honor these same revision,
scope and deletion checks. There is no derived vector cache in this module.

## 5. Enable extraction separately

```js
const extract = createExtractor({
  learning,
  enabled: (scope) => learningOptInFor(scope),
  generate: (input, { signal }) => approvedToolFreeModelCall(input, { signal }),
});
const result = await extract(selectedSourceReferences, scope, { signal });
```

The callbacks are host adapters. The desktop runtime owns model identity,
credentials, resource admission, timeout and token budgets. Supply no tools to
the extraction call. Its default opt-in is false. It handles at most eight
selected sources/32,000 source-text characters and eight proposals. One malformed
candidate rejects the whole batch before persistence. Cancellation, revoked
policy, changed sources and disabled opt-in prevent late results from landing.
Extraction never accepts a proposal, activates a skill or changes permissions.

The application host owns durable extraction claims and retry decisions. The
extractor itself does not register a turn-completion hook or automatically replay
a model call after restart; the desktop runtime supplies the hook. Proposals
themselves deduplicate by scope, key, text and
source revision; this does not eliminate repeated model-call cost.

## 6. Bridge reviewed procedures into existing skills

`learning.skillDraft({id, expectedRevision}, scope)` returns `{markdown, activate:
false, lesson}` for a current accepted procedure. An explicit `includeProposed:
true` also permits a still-pending procedure to be exported as an inactive draft.
It does not accept the lesson or change memory authority.

`skills.importLearningDraft(learning, {id, expectedRevision}, scope)` is the shared
registry bridge. It supports proposed and accepted procedures, preserves source
and lesson provenance, deduplicates repeat imports and appends a new draft version
when that lesson changes. The result appears alongside template, URL and verified-
task drafts on **Skills & recall**, in the same editor and activation flow.
Oversized exports are rejected, not truncated. Existing registry versions remain
the authority for active skill selection.

The integrated completion hook stages returned procedure proposals with:

```js
for (const { entry } of result.proposals) {
  if (entry.kind === "procedure") {
    skills.importLearningDraft(
      learning,
      {
        id: entry.id,
        expectedRevision: entry.revision,
      },
      scope,
    );
  }
}
```

The desktop runtime now constructs these services, provides authenticated local
review routes, and invokes opt-in extraction after completed chat/coding work.
The existing verified-coding proposal hook also feeds the same skills list.

Retain `lesson` provenance on the host's proposed-skill binding. Before activation,
recheck the current lesson revision/source and registry artifact. If a lesson is
forgotten or superseded, invalidate its derived pending selections and any vector
cache. Once copied into the skills registry, registry activation and disablement
remain host responsibilities. The bridge performs no cross-store side effect,
installs no executable script and cannot grant a command recipe.

To roll back a lesson, inspect the accepted revision history, propose its text
against the current lesson with still-eligible provenance, then review the new
proposal. A forgotten lesson cannot be restored via the history API.

## 7. Observe outcomes before automating refinement

`new LearningOutcomes({learning, evidence: {resolve}})` accepts only host-owned
receipts. `record({entryId, entryRevision, runId, receiptId}, scope)` requires an
actual receipt with `id`, `scope`, `runId`, `verified: true`, `outcome` (`passed`,
`failed` or `corrected`) and `lessons: [{id, revision}]` bound at run admission.
Recording the same outcome is idempotent; conflicting evidence is rejected.

Outcomes are observations, not a causal claim that a lesson helped. No score
automatically activates, disables, rewrites or generalizes a lesson. Compare
representative held-out tasks before adding policy for automatic refinements.

## Verification and remaining integration work

Run `node --test test/learning-module.test.cjs`. Tests use real runtime encryption,
SQLite transactions and the existing inactive-skill importer. They cover the
full lesson lifecycle, restart, scope/source exclusions, atomic correction failure,
stale approvals, late extraction, snapshots and receipt-backed outcomes.

All records are bounded: 500 lesson records per owner, 12,000 characters per
lesson, 12,000 serialized entry characters per snapshot and 5,000 outcome records
per owner. Rejected/superseded/forgotten entries consume the lesson-record budget;
retention/compaction is a later host policy, not silent deletion.

The desktop host adds schema installation, protected codecs, live source checks,
owner review UI, turn snapshots, idle extraction claims and derived-skill guards.
`learning-runtime.test.cjs` covers these host paths. `runtime-execution.test.cjs`
also verifies authenticated IPC revalidation before local coding effects.
These checks do not certify installed-app behavior, model lesson quality,
semantic retrieval or improved task success. Private lessons are excluded from
portable setup/deployment snapshots; profile migration needs the original OS
password store. Browser/remote conversations receive no personal learning context.
