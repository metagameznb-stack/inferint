# Inferint 0.49.0 source qualification: model settings discovery

Date: **2026-11-30**. Complete Windows regression: **1,102 passed, zero failed or
skipped**, 196.6 seconds. Final affected run: **48 passed**. The complete final run
includes nested RoPE/predictor metadata and connection-edit race regressions. The
actual source desktop journey passed with the final source, first-run setup and
scroll/polling refinements.

Production remains **0.40.0**. No installer promotion, real model/engine load,
production configuration change or reboot occurred. Production `desktop-data/state.json`
SHA-256 remains `9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.

## Delivered scope

- A shared passive inventory contains **53 canonical entries**, separate from
  the six existing behavioral chat recipes.
- Context reports retain native/original, advertised extended, configured,
  reported active, input and output limits as different facts.
- MTP discovery distinguishes server declarations, selected-model predictor
  advertisements, configured methods and unverified runtime effects.
- Thinking effort/mode/budget, sampling, KV/cache, compute and context-extension
  controls share the same provenance and native-name representation.
- Bounded same-server OpenAPI and model-detail refresh supplements existing
  native observations. Current host presets and saved launch requests are labeled
  by their meaning. Discovery performs no inference or feature activation.
- Live facts/declarations are scoped to identity/model/credentials/route and expire
  after five minutes. Refresh does not renew behavioral evidence lifetime.
- Cited online proposals may add documented setting mappings while preserving
  existing passing chat checks. Their effects remain unverified.
- The Connections inventory links to existing native review/staging/application;
  generated declarations retain shipped constraints and grant no lifecycle rights.
- Background Connections updates preserve scroll; unchanged inventory polls do
  not rebuild evidence panels.

## Evidence

| Check | Result |
| --- | --- |
| Full backend regression | 1,102/1,102; `tests-final.log` |
| Final affected regression | 48/48; `focused-final.log` |
| New discovery cases | 22 in `test/settings-discovery.test.cjs` |
| Additional compatibility cases | Source-backed control-only gain, credential/model/route/age scoping |
| Context | vLLM serving limit does not become training limit; RoPE original takes priority; nested scaled positions leave native unknown without original metadata |
| MTP | Positive/zero predictor metadata, architecture-qualified fields, Halogen server/model distinction, configured vLLM method/draft count |
| Thinking and sampling | Per-model effort choices, unsupported individual levels, local temperature zero versus server default |
| Schema | Local references/nested controls/primitive constraints; remote references and administrative routes ignored; recursive graphs bounded; defaults not active |
| Metadata | Bounded whitelist excludes arbitrary provider text and credential fields |
| Permission boundaries | Read-only limits cannot be writable capabilities; pinned native bounds cannot be loosened by dynamic declarations |
| Passive HTTP fixture | Metadata refresh used GET only, made no generation request and persisted declared settings |
| Desktop | Actual source main/preload/renderer: offline fit → simulated web/local reviewer → model/settings refresh → native review/stage → fitted ordinary chat → persistence |
| Desktop context | 131,072 native versus 1,048,576 extended ceiling and 4,096 advertised output ceiling |
| Desktop MTP | Model predictor advertisement shown with `verified: false` |
| Desktop staging | Temperature 0.25 reviewed and saved through the existing native dialog; not applied |
| Desktop navigation | First-run environment explicitly approved; inventory DOM in viewport; scroll preserved across a server-card render |
| Behavioral cache | Passive refresh left the prior profile's expiry unchanged |
| Connection editing | A changed endpoint cannot be overwritten by an earlier refresh; the refresh lock is released |

Final isolated desktop artifacts are under
`.cache/settings-app-dd41665eaf7c491dbbf137bde5c3faee`. All result flags passed,
including `passiveModelSettingsRefresh`, `nativeVersusExtendedContext`,
`modelMtpAdvertisementOnly`, `typedSettingsReviewedAndStaged`,
`settingsVisibleAndScrollPreserved`, `fittedAdapterUsedByChat` and `persisted`.
There was one simulated web call and one HTTP local-reviewer call. Actual models
loaded: zero. Logs, screenshots and local profiles are excluded from source control.
SafeStorage deprecation notices did not cause a feature failure.

The complete final regression and actual desktop journey include the final
metadata, refresh-fence and UI refinements. No unrelated source changes were made.
See [the guide and primary references](../MODEL_SETTINGS_DISCOVERY.md).

## Qualification boundaries

These are simulated server/model/document advertisements and reviewer responses.
They verify discovery, provenance, bounds, cache fences and application wiring.
They do not prove real MTP weights, runtime activation, speculative acceleration,
sampling effects, maximum allocation, every inference server/version/model,
Linux/macOS or an installed release. Native adapter capability verification and
resource/ownership checks remain separate. Discovery never tests a maximum by
allocating a huge KV cache or generating up to the claimed output limit.

The Connections screenshot is a navigation artifact; viewport/scroll assertions
and displayed-value checks provide the inventory evidence. Online declarations
are source-backed, not semantic proof. Unknown metadata stays unknown.
