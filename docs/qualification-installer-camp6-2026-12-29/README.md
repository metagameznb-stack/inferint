# Installer qualification — Camp 6 — 2026-12-29 (TheComputer)

Installer + clean-install verification for the ladder Camp 6 (installer half; the
recommendation-engine half was receipted by the Phase 5 provisioning acceptance at
`docs/qualification-provisioning-2026-12-28/`, revision `7501222`).

- **Machine:** TheComputer (W3 physical hardware), Windows 11 (10.0.26300.10251),
  RTX 5070 Ti, node v24.14.0 pinned on the Windows side.
- **Revision:** `1f0498d` (Camp 5 + Camp 7 + docs), branch `main`. Build host had
  6 mode-only diffs (`scripts/run-*.sh` 755→644, zero content change); the artifact
  is pinned by SHA-256 as actually built.
- **Drive policy:** everything on E: — repo `E:\inferint`, build output
  `E:\inferint-installer-camp6`, stable installer copy
  `E:\Inferint-0.54.4-installer-camp6.exe`. Nothing installed to C:.

## Results (all phases passed)

| Phase | Result |
|---|---|
| sync | `E:\inferint` fast-forwarded `7d0e036` → `1f0498d` |
| build | detached scheduled task, `--profile alpha`, `=== BUILD-DONE ===` 13:21:21Z |
| artifact-hash | SHA-256 `4844b8ff…349b86c` matches `build-metadata/artifacts.json` (191,431,815 B) |
| native-provenance | packaged worker `e2e3ec44…` / supervisor `69397ff4…` match `native-artifacts.json` (dotnet 10.0.404 / 10.0.15) |
| verify-suite | 51 tests, 49 pass, 0 fail, 2 Linux-only skips (1.28s, Windows node) |
| clean-install | NSIS silent `/S` into fresh `E:\Inferint-camp6`: exe + uninstaller + resources placed; no desktop shortcut |
| cleanup | silent uninstall removed the directory; task deleted; no residue |

## Honest scope

- **Certified here:** build, hashes, provenance, verification suite, silent
  clean-install placement and uninstall cycle — over SSH (session 0).
- **Deferred (attended):** desktop rendering, interactive wizard, app launch.
  Same limitation as the p1-0.54.4 receipt; needs an attended desktop session.
- **Data placement:** alpha Windows builds pin profile data to
  `%APPDATA%\inferint-alpha` by design (alpha isolation). The live alpha profile
  on this machine was not touched. Portable E: layout applies to non-alpha profiles.
- **Not a release certification:** Track-2 qualification receipt; the
  `resources/parity` release ledger is untouched (release decisions belong to Mike).