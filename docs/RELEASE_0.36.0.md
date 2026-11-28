# Inferint 0.36.0 Windows beta

Status: Windows acceptance passed. See the [bound release assessment](qualification-0.36.0/release-acceptance.json).
The 0.35.0 release remains the rollback. Distribution and launcher promotion have
separate receipts in the same qualification directory.
Both workspace launchers now target 0.36.0. Production data was backed up and its
state hash stayed unchanged. The production app was not opened automatically;
the new version takes effect on the next launch.

This release consolidates the universal Chat/Coding composer and the bounded
native optimization portfolio into the Windows application package. The composer
reuses existing PDF/image, Office/audio, capture and speech services. Conversation
restore and portable session bundles retain managed original attachments and saved
tool results; restored tools are not automatically rerun.

The only product behavior refinement in this convergence pass is an actionable
Optimize staging status when fresh model corroboration is required. The default
policy still holds staging, and Apply rechecks the policy. An explicit empirical-only
policy retains all experiment, identity, resource, quality and reproduction gates.

## Qualification

- 893 Node checks passed after the product refinement. Subsequent corrections
  changed only the packaged acceptance harness; the source comparison is retained
  in `qualification-0.36.0/harness-correction.json`.
- Seven additional lifecycle checks cover cached replies, grounding tool results,
  compaction, pending work, interrupted answers and reused message identities.
- The release journey uses a real app-owned llama.cpp b11960/Qwen3.5-4B server,
  real PDF extraction/OCR, approved coding with a real command checker, native
  optimization, actual process restart, portable restore and a newly completed
  follow-up reply. Periodic reviews are paused for controlled measurement while
  the default corroboration gate is tested before explicit empirical-only staging.
- Packaged speech/vision checks exercise relocated assets and native workers;
  they do not qualify physical camera/microphone hardware.
- Source, schemas, production dependency declarations and pinned packaged resources
  are checked. Receipts bind to the actual archive hash. The first candidate and
  an invalidated restart assertion are retained as historical evidence, not gates.

The acceptance receipt records both passing native journey phases and the fresh
passing speech/vision receipt. An earlier combined wrapper stopped on a missing
PowerShell hashing command; the corrected script passed independently on the same
archive. Raw failures remain unchanged and are not counted as passing tests.

The complete local asset set uses an offline ZIP64
distribution; it is an app/resource release, not an export of configured user data.

## Scope

Automatic optimization remains limited to the qualified Windows/NVIDIA dense
Qwen3.5 workload, mapped native controls and explicit budgets. Discovery/staging
for other server families does not imply live optimizer or native KV support.
Context sizing is workload-specific: this journey measures short Chat at 2,560
tokens and explicitly raises context to 8K for Coding and the grounded follow-up.
It does not qualify those larger workflows at the reduced Chat context.
The 2 GiB PDF ceiling remains conditional on processing budgets and document
complexity; the earlier padded-file test is not general large-document accuracy
qualification.

Native Linux acceptance, configured-environment export/redeploy, a versioned
editable master prompt, messaging channels, seamless browser handoff/resume and
the broader adapter-only consumer migration remain open.

See the [release plan and upstream research](plans/2026-11-27-release-convergence.md)
and [stage tracker](milestones.json). Halogen health/tokenization/timing metadata
is the most concrete next adapter follow-up; it still needs fixtures from a pinned
running build before stronger capability claims.
