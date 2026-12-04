# Alpha step 2: packaging review checkpoint

Build identity: **0.54.0-alpha.1**. Application source version: **0.54.0**.
Step 2 changes the release scripts and templates. No standalone app, installer
or distribution ZIP has been built, installed or published in this step.

## Starter artwork is included and checked

The release preparer generates a complete Electron resource list. It now carries
the starter catalog, three sheets, three manifests, the style guide, provenance
and asset notice into that list and the SHA-256 inventory. All **10 files** total
**1,218,670 bytes**. They land under `app/resources/sprite/starters`.

Preparation validates catalog paths, sheet hashes, frame dimensions/indexes and
the exact allowed file set. The packaged resource checker independently derives
the required list from source; omitting starters from the inventory cannot make
them disappear from verification. Missing, changed or unexpected sprite files
fail the check. Staging also checks the actual starter files before copying and
requires current starter-aware resource evidence.

The optional approximately 5.18 GB Klein generator/runtime cache is excluded from
the default resource list. Existing speech, vision, motion and embedding packaging
is preserved. Private photos and user-generated avatars are not release resources.

## One build identity

`scripts/alpha-metadata.cjs` derives the build label from the numeric source
version. Staging renders the launcher and README from templates, writes
`alpha-build.json`, and uses the same identity for the support matrix and payload
manifest. Generated metadata is included in the payload's checksum inventory.

For this candidate:

| Field | Value |
| --- | --- |
| Source version | `0.54.0` |
| Distribution build | `0.54.0-alpha.1` |
| Alpha profile | `%LOCALAPPDATA%\Inferint-Alpha\0.54.0-alpha.1` |
| Production | Existing 0.50.0 installation/profile remain separate |

An unrendered source launcher stops before creating a profile. Unsupported build
values, missing placeholders and unresolved template variables fail staging.
The frozen 0.51 package is not modified by changes to these source templates.

## Verification performed

**42 targeted checks passed**, zero failures, skips or cancellations:

```powershell
node --test test/alpha*.test.cjs test/sprite*.test.cjs
```

Coverage includes corrupted/missing sheets, invalid manifest frames, catalog
traversal, unexpected source/payload files, stale resource receipts, consistent
labels across all generated files, checksum coverage for generated metadata, and
the unrendered launcher's behavior on Windows. Staging was exercised with a tiny
fixture containing nonexecutable placeholder app files, not a real packaged app.
A different fixture source version verified that labels follow the selected
project rather than the developer checkout.

The real `node scripts/prepare-app-release.cjs` completed against retained pinned
assets. It produced **517 resource entries**, **6,517,188,570 bytes** before the
separate existing embedding pins/manifests. All 10 starter entries match the
generated builder destinations, and no optional generator cache is selected.
This preparation hashes existing assets and writes configuration/inventory JSON;
it does not build or copy a full application.

Production state SHA-256 remains
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
The immutable [step 1 source tag](SOURCE_FREEZE.md) still points to
`a1cc7175af577602a45a16a206b4087947d96c8a`.

## Review boundary

Work stops after step 2. Step 3 will build and independently verify the standalone
candidate using the generated configuration at
`.cache/release-0.54.0/electron-builder.json`. Actual packaged feature acceptance,
clean-PC testing, refreshed tester coverage documentation and distribution remain
later steps. No final distribution tag has been created.
