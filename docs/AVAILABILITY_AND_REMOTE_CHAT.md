# Availability, scheduled care and browser chat

Status: unshipped 0.54.0 source, added before project-memory milestone M4.
Installed 0.50.0 and the alpha installer are unchanged.

## 1. Set up crash recovery early

The first-run discovery screen now recommends **Set up automatic startup and
recovery**. It opens the existing reviewed startup controls before a model
connection is required. After setup, use **Availability and remote chat** in the
main header, or the existing Managed runners control.

Choose the independent watchdog, Windows sign-in startup and, optionally, a saved
managed inference server. Review and confirm the changes in the native dialog.
Merely opening setup installs nothing. The model-free watchdog can restart a
crashed or missing Inferint process. Related-server launch retains its separate
executable/profile and resource checks. Unknown task outcomes remain paused;
restart does not replay them.

**This is a Windows user-session supervisor, not a pre-sign-in system service.**
It starts after Windows sign-in. It does not make the desktop harness available
while everyone is signed out, wake a sleeping computer, or create a Linux system
service. See [recovery/startup](RECOVERY_AND_STARTUP.md) for tray controls, crash
limits, native-state recovery and the previously qualified scope.

## 2. Schedule maintenance and repair

Open **Availability and remote chat → Scheduled maintenance and repair**. Each
schedule has an enable switch, interval, next due time, last result and **Run now**.
Maintenance and repair start disabled. Their intervals are 5–43,200 minutes.

| Schedule | Actual work | Boundary |
| --- | --- | --- |
| Maintenance checks | Check diagnostic-storage health, protected-runtime availability and startup warnings | Reports problems; does not delete data or alter model settings |
| Safe repair | Match saved tool replies to their existing durable delivery proofs and repair eligible missing acknowledgements | Does not assume unknown external effects completed, repeat tools, restore conflicting checkpoints or replace credentials |
| Self-improvement reviews | Reuse the existing evidence-based optimization scheduler, optionally reviewing with the already-loaded local model and staging validated suggestions | Does not rewrite Inferint, install updates, run arbitrary commands or apply staged server changes |

Repair examines at most 100 conversations and 200 eligible saved replies per run;
its result reports a limit when reached. Unproven replies remain unacknowledged.
Other problems require the normal local recovery/approval controls. A successful
repair run describes the limited operation completed, not a guarantee that every
system problem was fixed.

Schedules run while Inferint is open and idle. Busy work defers care for a minute.
Missed intervals coalesce into one run rather than a backlog. Policy edits use a
revision check and cancel cooperative work. Care has a cooperative one-minute
budget; existing bounded operations may finish before cancellation is observed.
The latest twenty results for each care job are retained locally.

After a crash, an unfinished care claim becomes **interrupted**. It does not resume
unknown actions. A later due run repeats only the fixed health/proof-check recipe.
Care policy/history live under `<data folder>/care/schedule.json`. The existing
improvement scheduler retains its own durable diagnostic database and controls.
See [recurring reviews](SCHEDULED_REVIEWS.md) for its narrower guarantees and
1–1,440 minute interval. Its existing defaults are preserved.

## 3. Set up chat from an ordinary browser

The remote computer needs a browser, the portal URL and your portal password.
It does **not** need a Tailscale client, account, extension or model installation.
The Inferint computer needs Tailscale, the running harness and an available model
server. The host may use the watchdog above to remain available after sign-in.

This uses **Tailscale Funnel**, which exposes a public HTTPS login page.
Ordinary Tailscale Serve is private to a tailnet and does not satisfy the
no-remote-install requirement. Funnel requires an eligible Tailscale account,
MagicDNS, HTTPS and permission in the tailnet policy. It has provider bandwidth
limits. [Tailscale's Funnel requirements](https://tailscale.com/docs/features/tailscale-funnel)
describe these prerequisites.

Tailscale currently offers a free Personal tier for **non-commercial use**.
Business deployments must check the applicable plan; Inferint does not promise
that employee/client deployments qualify for that free tier.
[Current plan terms](https://tailscale.com/pricing).

On the Inferint computer:

1. Open **Availability and remote chat → Chat from another browser**.
2. Use **Create / sign into Tailscale** and **Install Tailscale on this computer**
   as needed. Sign in through Tailscale's own application. Enable the documented
   HTTPS/Funnel prerequisites if prompted by Tailscale.
3. Keep **Full chat workspace** selected. It follows the primary model selected
   in the desktop Prompt view, including later changes. Review the shared-access
   disclosure: this exposes the existing conversations and chat tools to the
   password holder. The optional restricted-text mode retains selected-model,
   portal-only history.
4. Enter a unique password or passphrase of at least fourteen characters.
   Upgrading a restricted-text portal requires a different password and another
   local exposure confirmation; old grants never expand automatically.
5. Normally retain the proposed local chat port. Use **Check Tailscale connection**
   to verify sign-in and the proposed hostname.
6. Choose **Review remote chat setup**. Inspect the HTTPS URL and exposure summary.
7. Choose **Enable reviewed remote chat** and confirm the native local dialog.
8. Open the displayed URL on another device and enter the portal password.

Inferint manages only a dedicated HTTPS endpoint on port **8443** and a
loopback-only chat server. It refuses to replace an existing Serve/Funnel endpoint
on that port. It never resets the whole Tailscale configuration or opens an
inference-server/admin port. A stale setup review, changed model selection or
changed Tailscale identity requires another review. The URL may be blocked by
networks that disallow port 8443; normal Internet connectivity is still required.
Do not edit the same Tailscale port concurrently in another application during
review/apply: CLI checks are not a transaction across independent applications.
The installed CLI inspected for this increment was 1.102.2; older CLI versions
may need an update to support the current command options.

Funnel runs with Tailscale's background persistence. Restarting Inferint reopens
its approved local listener and verifies the existing tunnel mapping; it does not
silently replace a changed mapping. Funnel alone starts neither Inferint nor the
model server. [Tailscale CLI persistence](https://tailscale.com/docs/reference/tailscale-cli/funnel)
explains what survives Tailscale/reboot. If the host sleeps, signs out or stops
Inferint, chat is unavailable even if the Funnel address still exists.

## 4. Use the full chat workspace

Open the URL, sign in, and use the same Prompt view as the desktop. The portal
uses the **primary model**, not a separately selected remote chat model. Select
that model on the desktop; connected model changes propagate to the browser.
The [desktop switching follow-up](MODEL_SWITCHING.md) preserves the current
thread and keeps portal selection read-only, including its RPC permissions.
Speech, embeddings and local vision retain their existing specialized model
routes. Availability still depends on installed services, capability grants,
hardware and the selected model; remote access does not create missing services.

| Workflow | Browser behavior |
| --- | --- |
| Text and tools | Same composer, context handling, standing instructions and enabled tools; advanced preview features use the same explicit toggle as the desktop |
| Files, PDF and images | Attach a local browser file; the host uses its existing durable import, indexing and vision routes |
| Dictation, TTS and audio conversation | Browser microphone and playback; the host's configured STT/TTS and primary chat model do the processing |
| Vision and video | Same imported-image/video workflows; browser webcam and explicitly shared browser screen provide sampled visual input |
| Web research | Same configured provider, retained evidence and task controls; CAPTCHA/login interaction in a host browser still requires access to that browser or its existing handoff path |
| Co-work | Native host windows and managed browser targets remain host-side; **Share this browser screen** is separately labelled sampled input and grants no control over the visiting computer |
| Coding | Same natural-language planning, accepted specifications, milestones, workspace/command approvals, protected execution and checks |
| Memory, recovery and prompts | Same configured memory, editable master prompt, conversation checkpoints and recovery reviews |

Microphone and camera use the visiting browser's permission prompts. Screen
sharing opens a fresh browser chooser directly from the user's click; it cannot
be silently restored after a restart. Browser/platform support varies, especially
for mobile screen sharing and audio-device selection. These constraints follow
the [W3C Screen Capture draft](https://www.w3.org/TR/screen-capture/).
Autoplay may require a click before audio can play. Closing/hiding a page invokes
the existing media stop behavior. Host PC co-work observes the Inferint computer;
it does not install a remote-control agent on the visiting computer.

**Shared owner access:** the full portal includes ordinary desktop conversations,
project work and chat settings. Password holders can invoke enabled tools and
approve their normal chat requests. This is one shared workspace, not separate
employee accounts, isolated tenants or private per-person history. Enable it only
for people permitted to use that workspace. Host startup, tunnel publication,
backup/redeployment and installer administration remain local; there is no
arbitrary IPC or filesystem-download endpoint.

A new full-browser login signs out the previous controlling browser and cancels
its owned active responses/resources. Merely losing connectivity can leave
background coding running, as on the desktop; inspect its retained task state on
return. After the last event connection closes, browser-owned interactive media
is released after five seconds. Later desktop-owned work is not stopped by an
older remote session's revocation. Actions requiring a missing/expired browser
confirmation stop instead of approving themselves.

### Files in both directions

Choose **Attach file or image**, **Import session**, or a workflow's import
control. Its browser picker uploads the selected file using streaming disk I/O;
Inferint then invokes the same native importer. Coding folder/command selection
instead requests an **absolute path on the Inferint host**, explicitly labelled
as such. It does not mistake a browser-local folder for the host project.

Use a generated tool result's **Download generated file** button, transcript or
session export, or **Download workspace file** for a relative path inside the
currently approved coding workspace. Save dialogs ask for a filename and produce
a browser download. Download links are bound to the signed-in session, expire
after ten minutes, and reject changed files. Signing out invalidates them.

Transfer limits are 20 MiB per ordinary upload and 2 GiB for PDF, supported video
and Inferint session bundles. Native importer limits still apply, including
image/audio limits and PDF resource admission; a transfer allowance does not
promise a document can be processed on every machine. Two uploads may run at
once. Staging allows 256 files / 4 GiB, requires free-disk headroom of twice the
incoming size plus 2 GiB, and removes expired staging files after 24 hours on the
next cleanup. Imported durable attachments remain in their normal storage.
Downloads permit up to 8 GiB and 256 live tickets. Interrupted transfers must be
selected again; there is no automatic partial-upload resume.

### Interrupted and uncertain actions

Each semantic browser action carries a durable request ID and server timestamp.
A duplicate accepted ID is never dispatched again. An unavailable response is
not automatically retried. **Review uncertain portal actions** lists unresolved
receipts: inspect the actual task/file/tool evidence, then record whether the
action completed or was not executed. This records an observation; it does not
undo effects, grant a retry, or replace the protected runtime's own recovery gate.
Pending questions expire after four minutes and are tied to the controlling
session. Revocation invalidates them immediately.

Receipts live in `<data folder>/remote/actions.json`, retain at most 2,048
entries, prune completed entries after 24 hours when another action arrives,
and preserve unresolved entries until review. Results are bounded and input
payloads are not copied into the receipt file. Unresolved budget exhaustion
requires inspection before further semantic actions. Live audio/frame/draft
traffic does not create a receipt for every sample.

### Existing restricted-text portals

Existing `inferint.portal/1` grants keep their original text-only page, selected
models and separate portal-created history. They do not expose desktop tools or
project-linked conversations. Their existing limits remain 100 conversations,
100 accepted requests per conversation, 32,000 message characters and 64 KiB
request bodies. To get the full workspace, review a new **Full chat workspace**
setup locally with a new password. Source installation alone never upgrades an
existing exposure grant.

## 5. Passwords, sign-out and disabling

Passwords are stored as salted scrypt hashes under `<data folder>/remote/portal.json`,
not plaintext. Browser sessions are temporary, with secure HttpOnly, SameSite
cookies, a thirty-minute idle timeout and a twelve-hour maximum lifetime.
Mutations require the exact portal origin plus a per-session anti-forgery token.
Full-client background polling does not renew the idle timeout; chat activity
does. Login attempts, sessions, HTTP sizes and traffic are bounded. Forwarded IP headers
cannot bypass the global login throttle. Model output is rendered as text.

**Sign out** ends that browser session. **Sign out all remote browsers** in the
desktop revokes all sessions and stops active remote responses. Reviewing and
applying a new password also revokes existing sessions. Restart requires a fresh
browser sign-in; credentials and session tokens are not placed in URL parameters
or browser storage.

**Disable remote chat** first disables the local listener and revokes access,
then removes only a matching Inferint-owned Funnel endpoint. If the mapping was
changed externally or Tailscale is unavailable, the local portal stays disabled
and the UI explains that the old tunnel needs inspection. A failed enable also
disables the listener and attempts scoped tunnel cleanup. Do not rely on a URL
until the setup/readback check succeeds.

Keep the data folder private: password hashes, conversation contents and care
history are sensitive. These new files have not yet been qualified for the
configured-deployment/GitHub-backup export workflows. Reestablish Tailscale
identity and remote approval on a different host rather than assuming portable
tunnel grants.

## 6. Implementation and evidence

| Source | Responsibility |
| --- | --- |
| `src/lifecycle/*` | Existing watchdog, reviewed sign-in setup and related-runner grant |
| `src/availability/care.cjs` | Fixed durable care schedules, cancellation and results |
| `src/availability/desktop.cjs` | Local setup, exact approvals and narrow callbacks |
| `src/remote/tailscale.cjs` | Bounded CLI calls, ownership checks and tunnel readback |
| `src/remote/portal.cjs` | Loopback HTTP, passwords/sessions, v1/v2 grants and authenticated UI assets |
| `src/remote/actions.cjs` | Concrete shared chat action catalog; host administration excluded |
| `src/remote/full.cjs` | Browser RPC, durable receipts, approvals, events and resource ownership |
| `src/remote/files.cjs` | Streamed staging and session-bound file transfers |
| `src/remote/primary.cjs` | Shared validated primary model selection |
| `src/remote/web/*` | Login/legacy page plus transport and layout for the shared renderer |
| `src/renderer/availability-panel.js` | Human-readable setup/schedule controls |
| `src/testing/availability.cjs`, `src/testing/full-chat-journey.cjs` | Isolated legacy/full browser and restart acceptance |

Repeat the full-client check with `node scripts/check-remote-full.cjs`, or the
legacy compatibility journey with `node scripts/check-availability.cjs`.
Its Tailscale mutation and model replies are fixtures; browser interaction,
protected runtime, local HTTP, storage and restart are real. It publishes nothing.
The test window uses a trustworthy loopback origin as an HTTPS-termination
surrogate; that is not qualification of a real Internet Funnel or another PC.
See [full-client evidence](qualification-0.54.0/REMOTE_FULL_CHAT.md) and the
[earlier restricted-portal evidence](qualification-0.54.0/AVAILABILITY_REMOTE.md) for results
and remaining hardware/platform/release gates. The later [M4 project memory](PROJECT_MEMORY.md) increment uses this same full-chat transport.
