# Moving projects and avatars

Added in 0.54.1. A configured-deployment export now includes the project library
and saved avatar library automatically. Session exports include the project linked
to that conversation. Global avatars travel with a configured setup, rather than
with an individual conversation.

## What travels

- Project specifications, version history, discussions and submitted source files.
- The milestone definition, previous progress and recorded design decisions.
- Historical check ledgers, including previous results, waivers and blocker
  answers. Unapplied model proposals remain in the original archived record. Original records and receipts are retained as readable JSON under
  `project-imports/<new-project-id>`; submitted files use managed attachment
  storage and are rebound to their recorded IDs; repeated exports retain earlier archives.
- Animated and static avatars, PNG sheets/manifests, the selected avatar and its
  opacity, proportional layout, size and upscaling settings. A saved reference
  image and starter registrations also travel.

Project content can be private **even when conversation history is unchecked**.
The export dialog and dependency inventory disclose this. Review the package
before sharing it with an employee or client. The separate GitHub setup-backup
format retains its existing narrower scope.

## What happens on the destination

1. The importer reserves space for staging and the restored copies, then validates
   file sizes, SHA-256 hashes, project/spec schemas and
   sprite grids. Missing or altered required payloads stop restoration.
2. Projects and avatars receive destination IDs. Conversation project references
   and submitted-source paths are rebound. A conflicting local document or image
   is preserved, using another ID for the imported item.
3. The project shows an **Imported project** notice and historical progress.
   Accept the spec and milestones again, create a destination task, approve its
   workspace/commands and rerun checks. Previous successful checks remain
   historical; they do not count as current completion.
4. Existing destination project edits and avatar display preferences are retained
   on repeated imports/updates. A fresh installation uses the packaged avatar
   selection and display settings. Choose an imported avatar from the library when you want to switch.

No source workspace grants, live task ownership, memory-cache keys, running jobs
or native-process permissions are activated by import. Project maps and vectors
are rebuilt from the newly approved destination workspace. Generator executables,
generation jobs and model-release permissions require destination configuration;
the saved avatar itself works without the generator.

An imported conversation's old project task is archived with its restore notice.
It cannot be resumed as a newly authorized task. Inspect any old pending external
action before beginning related work; copying documents cannot undo its effects.

## Old packages and size limits

The deployment and session schema names remain `inferint.deployment/1` and
`harbor.bundle/1`. New deployments carrying portable setup data use **reader 2**;
project-bearing session bundles use **minimumReader 2**. Old readers refuse these
packages rather than silently dropping the project. New readers still accept
legacy reader-1 packages. If a legacy conversation refers to an absent project,
the reference is detached with a visible notice and its old task is archived.

Existing bounds remain: 64 projects, 2 MiB per live project record, 8 MiB per
historical check ledger, 32 avatars, 5 MiB per PNG sheet and the existing sprite
grid/dimension limits. Project sources use the 2 GiB per-file ceiling. A full
destination library blocks additional imports without overwriting its contents.
Cancelling a deployment inventory also cancels hashing large submitted sources.
Derived caches, entire coding worktrees and arbitrary external tool outputs are
not inferred as dependencies; add an explicit workspace/tool asset when needed.

Implementation: [`src/portable`](../src/portable), deployment capture/installer and
session bundles. Tests cover a different data root, static/animated avatars,
PNG decoding, re-export, legacy references, missing/corrupt payloads, links,
conflicting IDs, destination edits and fresh authorization.
