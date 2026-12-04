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
3. Select the connected models that remote chat may use. Unlisted models are
   unavailable remotely. No desktop conversation is shared by this selection.
4. Enter a unique password or passphrase of at least fourteen characters.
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

## 4. Use the portal

Sign in, choose a model, select **New conversation**, enter a message and **Send**.
Responses update in the same page. **Stop response** cancels the active remote
request. A browser disconnect does not automatically discard a response: reopen,
sign in and select the saved conversation. Restart does not replay an accepted
request; an interrupted notice tells you to inspect retained output first.

This first portal provides **text chat** and saved portal-conversation history.
Files, images, voice, desktop tools, coding, recovery approvals and administration
remain in the desktop harness. It uses the selected connection's current settings
and the harness's standing instructions. These requests still use the existing
protected chat runtime, context admission, output guards and recovery gates.
Its two internal conversation-evidence helpers can check/search that same
conversation; they do not read other conversations or grant desktop/tool access.

Everyone with the same portal password can see the portal-created conversations
and use its selected models. This is shared owner-authorized access, not separate
employee accounts or per-person private history. Ordinary desktop conversations
and project-linked tasks are not exposed. A local owner can inspect portal chats
in the desktop's normal conversation history.

The first implementation permits 100 portal conversations and 100 accepted
requests per conversation. Messages are at most 32,000 characters within a 64 KiB
JSON body budget. The browser displays bounded recent history for one selected
conversation; full saved history remains on the host and normal model context
limits still apply. Only one portal generation runs at once; busy local model
work can defer a new request. Sending an unknown request after a crash requires
an explicit new action rather than automatic retry.

## 5. Passwords, sign-out and disabling

Passwords are stored as salted scrypt hashes under `<data folder>/remote/portal.json`,
not plaintext. Browser sessions are temporary, with secure HttpOnly, SameSite
cookies, a thirty-minute idle timeout and a twelve-hour maximum lifetime.
Mutations require the exact portal origin plus a per-session anti-forgery token.
Login attempts, sessions, HTTP sizes and traffic are bounded. Forwarded IP headers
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
| `src/remote/portal.cjs` | Loopback HTTP, passwords/sessions, bounded history and durable send IDs |
| `src/remote/web/*` | Standalone browser chat page |
| `src/renderer/availability-panel.js` | Human-readable setup/schedule controls |
| `src/testing/availability.cjs` | Source-app/browser/restart acceptance journey |

Repeat the isolated source-app check with `node scripts/check-availability.cjs`.
Its Tailscale mutation and model replies are fixtures; browser interaction,
protected runtime, local HTTP, storage and restart are real. It publishes nothing.
The test window uses a trustworthy loopback origin as an HTTPS-termination
surrogate; that is not qualification of a real Internet Funnel or another PC.
See [acceptance evidence](qualification-0.54.0/AVAILABILITY_REMOTE.md) for results
and remaining hardware/platform/release gates. M4 project memory is not included.
