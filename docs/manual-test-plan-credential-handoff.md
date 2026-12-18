# Inferint Manual Test Plan — Credential Handoff, UI Pass, Workspace Features

Build under test: `main` @ post-`a5fd349` (workspace features: conversation sorting, projects view, artifact registry).
Run on: **Windows** (The Computer, RTX 5070 Ti) and **Linux** (tessera, gfx1151).

Legend: [W] Windows-only emphasis · [L] Linux-only emphasis · [B] Both.
Use a THROWAWAY secret for every test (e.g. a real-but-burner API key). Never a production credential.

---

## A. Prerequisites & environment

- [ ] [B] A1. Launch Inferint. App opens, no console errors in devtools (Ctrl+Shift+I).
- [ ] [B] A2. Settings/Health shows secure storage status. Note whether it says protected/available.
  - Linux: expects libsecret/GNOME Keyring (or kwallet). If unavailable, the app must still run with vault disabled (pass-through) — that itself is test A3.
  - Windows: expects DPAPI/Credential Manager.
- [ ] [B] A3. If storage is unavailable: confirm the app does NOT crash and connect/chat still work (keys held in-session only, server card shows "No key stored" / session state).
- [ ] [B] A4. Connect a local or remote OpenAI-compatible endpoint. Confirm it appears in the server list.
- [ ] [B] A5. Connect WITH an API key. Server card tag must read **"Key protected by OS vault"** (when storage is available) — this is the new UI-pass tag, replacing "Connected · externally managed".
- [ ] [B] A6. Connect WITHOUT a key. Card tag reads "No key stored" or "Key held for this session".
- [ ] [B] A7. Connect-form API key placeholder now reads "Stored in the OS-protected secret vault when available".

## B. Chat credential handoff (core feature)

- [ ] [B] B1. In chat, paste a message containing a secret-shaped token, e.g. `use api_key=*** real key> for this run`.
  - Expected: message persists showing `api_key=[[vault:chat-xxxxxxxxxxxxxxxx]]` — the literal key must NOT appear anywhere in the UI after reload.
- [ ] [B] B2. Restart the app (or reopen the conversation). The pasted secret must be gone from history; only the `[[vault:...]]` reference remains.
- [ ] [B] B3. Send a follow-up that requires the key (e.g. "use that key to list models"). The request must succeed — the reference resolves to the real value only inside the model request.
- [ ] [B] B4. Ask the model to repeat/echo the key. If it echoes a secret-shaped string, the persisted assistant message must show a `[[vault:...]]` reference, not the plaintext (echo backstop).
- [ ] [B] B5. Paste a JWT (`eyJ...` long token), a `ghp_...` token, an AWS `AKIA...` key, and a URL with embedded password (`https://user:pass@host`). Each must be vaulted + referenced, none persisted plaintext.
- [ ] [B] B6. Paste `password=hunter2example` style key=value. Label kept, value vaulted.
- [ ] [B] B7. Type a plain message with NO secret. It must pass through unchanged (no false-positive vaulting).
- [ ] [B] B8. Type a message containing the literal text `[[vault:chat-deadbeefdeadbeef]]` (unknown alias). It must be left as-is; no invented value; request still sends.

## C. Connection-key vault (preferential store)

- [ ] [B] C1. Add a connection with a key → key goes to vault under alias `connection:<id>`.
- [ ] [B] C2. Restart app. Re-open the connection: it must still authenticate (vault-preferential read). Legacy blob (if any) is migrated on startup; after first resolution the plaintext blob is dropped.
- [ ] [B] C3. Route correlation: switch between two connections with different keys; the app must not mix up keys (identity fingerprint, not value).
- [ ] [W] C4. Windows: confirm the key is NOT recoverable from the app's userData folder in plaintext (check `secret-vault.json` — should be encrypted/OS-protected, not raw keys).
- [ ] [L] C5. Linux: same check; also confirm keyring entry appears (secret-tool service) if libsecret backend is used.

## D. Coding-task path (newly wired this pass)

- [ ] [B] D1. Start a coding task. In the objective/constraints/criteria/plan, paste a secret (e.g. objective: "deploy using api_key=*** key>").
  - Expected: task record stores `[[vault:...]]` reference, not the key.
- [ ] [B] D2. Run the task. The model request must receive the REAL key (system-prompt resolution at point of use) — task proceeds without auth errors.
- [ ] [B] D3. Task recovery: block a task, then answer the blocker with a reply containing a secret. The reply draft and recovery approach must persist sanitized; the resumed request resolves the real value.
- [ ] [B] D4. Verify a criterion with a note containing a secret. Evidence note persists sanitized.
- [ ] [B] D5. If the model echoes a secret during a task round, the persisted assistant message shows a reference (task executor echo backstop — new this pass).

## E. Persistence & leakage audits

- [ ] [B] E1. After all the above, grep the app's state/session files for the throwaway secret value. Must find ZERO plaintext hits.
  - Linux: `grep -r "<throwaway>" ~/.config/<app>/ 2>/dev/null` (adjust userData path)
  - Windows: `Select-String -Path "$env:APPDATA\<app>\*" -Pattern "<throwaway>" -Recurse`
- [ ] [B] E2. Export a session (if the export feature exists). Exported file must contain references, never plaintext secrets.
- [ ] [B] E3. Check logs (devtools console + any log files). No secret values in log output.
- [ ] [B] E4. Restart under storage-locked conditions (e.g. Linux: lock keyring; Windows: not applicable — note result). App must show "Keystore locked" state, not crash, and server cards show the locked tag.

## F. UI pass specifics

- [ ] [B] F1. Server list: every card shows the correct credential tag (protected / session / none / locked).
- [ ] [B] F2. Connect form copy updated (vault wording).
- [ ] [B] F3. Chat message rendering: `[[vault:...]]` references render as visible text (not broken HTML); long messages wrap; no layout regressions vs. previous build.
- [ ] [B] F4. Composer: typing a secret and sending shows the sanitized reference in the message list immediately.
- [ ] [B] F5. Task attention/reply UI: reply draft saves and reloads sanitized.

## H. Conversation sorting & search (new)

- [ ] [B] H1. Sidebar shows a search box and a sort dropdown above the conversation list.
- [ ] [B] H2. Sort options: Recent activity (default), Newest first, Title A–Z, By project. Each reorders the list correctly.
- [ ] [B] H3. Sort choice persists across app restarts.
- [ ] [B] H4. Search filters conversations by title (and project name); clearing it restores the list.
- [ ] [B] H5. Conversations attached to a project show a small project badge.
- [ ] [B] H6. Sending a message moves that conversation to the top under "Recent activity".

## I. Projects workspace view (new)

- [ ] [B] I1. Sidebar nav has "Projects" and "Artifacts" entries; both views open.
- [ ] [B] I2. Projects view lists every project with status, its attached conversations (clickable → opens that conversation), bound coding tasks with workspace roots, and indexed artifacts.
- [ ] [B] I3. "Reveal folder" on a task workspace opens the file manager at that folder.
- [ ] [B] I4. Empty state shows guidance when no projects exist.
- [ ] [B] I5. Refresh button reloads the view.

## J. Artifact registry & browser (new)

- [ ] [B] J1. Ask the model to create a file (file tool enabled). The Artifacts view lists it with kind=output, size, date, source conversation.
- [ ] [B] J2. Attach a file to a conversation. The Artifacts view lists it with kind=input.
- [ ] [B] J3. "Open artifacts folder" opens the outputs directory; the created file is inside it.
- [ ] [B] J4. "Reveal" on an artifact opens the file manager with the file selected.
- [ ] [B] J5. Associate an artifact with a project via the dropdown; it then appears under that project in the Projects view and in the Artifacts filter.
- [ ] [B] J6. Filtering by conversation and by project works; combinations work.
- [ ] [B] J7. Files created inside a project-bound conversation are auto-associated with that project.
- [ ] [B] J8. Deleted files show a "file missing" marker and disable Reveal.
- [ ] [B] J9. Registry file `<data>/artifact-registry.json` contains metadata only — no file contents, no secrets.

## K. Theme modes (new)

- [ ] [B] K1. Sidebar footer has a Theme selector: system / light / dark / chameleon (wallpaper).
- [ ] [B] K2. Light: whole UI switches to a light palette — backgrounds, panels, text, borders; no dark-on-light unreadable spots; scrollbars follow.
- [ ] [B] K3. Dark: returns to the original dark design (pixel-comparable to pre-theme build).
- [ ] [B] K4. System: follows the OS appearance; switching OS light/dark while the app runs updates immediately (no restart).
- [ ] [B] K5. Chameleon: with a colorful wallpaper, accents and surfaces pick up the wallpaper's dominant hue; text stays readable; warn/error colors stay amber/red.
- [ ] [B] K6. Chameleon with a gray/black wallpaper: falls back to the base theme without errors.
- [ ] [B] K7. Theme choice survives app restart (persisted in ui prefs).
- [ ] [B] K8. Window background (the area behind content during resize/load) matches the active theme — no dark flash in light mode.
- [ ] [B] K9. Dialogs, tooltips, project plan cards, and the artifact browser all respect the active theme.
- [ ] [W] K10. On Windows: chameleon reads the desktop wallpaper (registry/transcoded cache) and behaves like K5–K6.

## G. Regression smoke (both platforms)

- [ ] [B] G1. Normal chat round-trip (no secrets) works; streaming deltas render.
- [ ] [B] G2. Tool calls execute; task completion flow (finish_task) works.
- [ ] [B] G3. Compression/compact path works with vault references present in history.
- [ ] [B] G4. Automation/queued-input paths still function.
- [ ] [L] G5. Linux: app survives GPU/ROCm environment without regression (no new crashes vs. baseline).
- [ ] [W] G6. Windows: NVIDIA path (CUDA inference) works; no new crashes.

---

## Reporting format

For each failure, record: test ID, platform, exact steps, expected vs. actual, screenshot/console output. Pass/fail per section is enough for a quick sweep; flag any B-section failure as P0 (credential leakage risk).