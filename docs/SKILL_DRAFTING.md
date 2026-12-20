# Skills: templates, URLs and system proposals

Status: source implementation. A new build is required to use these controls;
this document does not qualify an installed package or live-model draft quality.

## One skills list

Open **Skills & recall** beside the composer. Skills can be managed before a
conversation is selected. Each item shows its original source, current status,
latest version and active version when there is one. Imported skills, template
drafts, verified-work proposals and procedures handed over by the modular learning
service all use the same registry, review editor and activation controls.

Selecting a skill or configuring conversation recall still requires a selected
conversation. The skills list is shared owner workspace content, not a separate
multi-user account or permission system.

## Draft from template

1. Choose **Draft new skill**, then **Draft from template**.
2. Edit its name, when to use it and instructions. The template has sections for
   prerequisites, procedure, verification, stop conditions, sources and limitations.
3. Choose **Save edited draft and scan**. The source and saved revisions remain
   available for inspection.
4. Choose **Review and activate this version** when ready. Saving or generating a
   draft never activates it. Selecting it in a conversation remains a separate step.

## Draft from URL

1. Choose **Draft new skill**, then **Draft from URL**.
2. Enter an accessible public skill, repository or article URL and describe what
   the skill should help you do. An optional repository-relative `SKILL.md` path
   focuses a repository import on a specific skill.
3. Choose **Fetch and draft skill**. Traversal progress and cancellation use the
   existing workflow-operation status. The primary model is called without tools.
4. Review the populated template, source files, provenance and scan findings in
   the same editor used for manual drafts.

If the repository contains several skill definitions, the operation stops for
source review before generation. Choose one definition and **Inspect selected
skill**, or explicitly choose to synthesize from all inspected definitions.

If coverage is partial, narrow the source URL or select **Use only the inspected
subset** before drafting. Context admission can still reject a source that exceeds
the selected model's window; it is not silently reduced to fit.

**Other skill import options** retains literal `SKILL.md` URL/paste imports and
desktop folder imports. These preserve the imported instructions instead of asking
the model to synthesize a new procedure.

## Repository traversal

Public GitHub root, tree, file and raw-file URLs are supported. Branch names,
including slash-containing refs, resolve once to a commit. Every file's blob
identity is checked and its pinned URL and SHA-256 are retained. Selecting a
different skill inside that source keeps the pinned commit.

The importer traverses directories within the selected repository subtree and
reads eligible documentation. It follows in-scope Markdown/reference/HTML links
to supported text, including linked scripts as inspection data. Cycles are
deduplicated. Linked branch URLs are mapped to the same pinned source revision;
links to another repository or another ref are not followed.

Bounds are visible in the source receipt:

| Limit                                 | Bound   |
| ------------------------------------- | ------- |
| Directories traversed                 | 64      |
| Tree entries considered               | 4,000   |
| Directory depth                       | 12      |
| Text files read                       | 48      |
| Individual source file                | 64 KiB  |
| Combined source text                  | 384 KiB |
| Recorded documentation links          | 512     |
| Public GitHub API requests per import | 56      |

Oversized or unreadable eligible files, truncated listings and exhausted traversal
budgets produce a partial-coverage receipt. Traversal reserves requests for reading
source text; public-access or rate-limit failures are reported without acquiring
credentials. Source text is not silently clipped.
Hidden files, generated/dependency folders, credential-like paths, binary assets,
symbolic links and submodules are excluded. No downloaded script is installed or
executed. Ordinary public articles remain single-page sources; this is not an
unrestricted website crawler. Authenticated/private sources need a reviewed local
export, not browser credential collection or login bypass.

## System-written skills

The existing **Propose a workflow after verified coding tasks** preference creates
inactive drafts from actual task-check evidence. Those proposals appear once in
the skills list with **System · verified work** provenance. Preparation failures
and interrupted claims remain visible for review.

The modular learning service can supply a proposed or accepted procedure through
`Skills.importLearningDraft(learning, {id, expectedRevision}, scope)`. It is shown
as a system-proposed/learned procedure in this same list. Repeat handoffs of the
same lesson revision do not duplicate the skill. A later revision or correction
creates another draft version for review, preserving the old active version.
The source includes the lesson id, revision, status, scope and original evidence.

The [personal-learning runtime](LEARNING_RUNTIME.md) is integrated. Open
**Learning & remembered lessons** from this same page to enable approved-lesson
recall or opt-in automatic proposals. Its procedure proposals enter this skills
list automatically. Skill activation does not accept a pending memory lesson or
alter command permissions. Both learning choices default to off.

## Review and recovery

Candidate and source scans remain visible and heuristic. Dangerous candidate
instructions are quarantined. Credentials detected in source text prevent that
source from being sent to the model. Source content cannot activate itself,
install dependencies or grant execution permissions.

Edits bind to the version shown in the editor. A concurrent change rejects a stale
save. Source refocusing and model generation also recheck source version, model
identity, cancellation and network permission before saving. The learning host
invalidates derived selections when their lesson is forgotten or revoked.
Activation, use and export recheck the lesson revision and source. Independent
registry copies remain inspectable; forgetting a lesson does not erase source
conversations or manually edited skill history.

Use saved-version review to activate an older revision, or disable an active
skill. Generating a new draft does not silently switch a conversation's pinned
approved skill.

## Validation

`skill-drafting.test.cjs` exercises the shared editor against actual skills and
learning services: creation, URL generation, explicit coverage review, provenance,
version conflicts, learned-procedure handoff and separate activation.
`skill-repository-source.test.cjs` tests pinned traversal, refs, link cycles,
scope limits, size limits, blob integrity and cancellation with fixture transport.
Action-contract and existing skills/recall/learning tests remain applicable.
Fixture model output does not establish the quality of a real model's skill drafts.
