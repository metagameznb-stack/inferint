# Inferint 0.17.1: task attention and continuation

Paused tasks now request attention immediately through a native desktop notification, taskbar flashing when Inferint is in the background, a persistent notice across views/conversations, and an expanded question in the task panel. Clicking the notification opens the matching task. Duplicate saves do not send duplicate notifications. Outstanding questions resurface on restart.

Reply through **Review and reply → Reply and resume**, or type in the standard composer while its button says **Reply and resume**. Explicit Chat mode remains ordinary discussion. The answer and task transition are committed together before the executor starts. The same objective, project, criteria and cumulative budgets continue; this does not start a replacement task or silently replenish budgets. Reply drafts survive restarting while the task is waiting.

Unresolved operations still require an explicit reviewed outcome. Reconciliation checks the matching local journal before clearing task pending state. If a crash or disk error occurs between journal settlement and task persistence, the pending task remains reviewable and the same reconciliation can be retried safely. Restored/foreign task references are never adopted as local execution journals. If startup is unavailable, the answer remains saved and a persistent Resume task action is shown.

Windows desktop registration is per-user and requires no administrator rights. Inferint maintains its own **Inferint task notifications** Start Menu shortcut, retaining the original data profile. Notifications contain a generic attention message; detailed questions remain inside Inferint. Notifications operate while Inferint is running, and waiting state survives closing it. Windows notification settings can suppress popups; the in-app notice remains visible. Platform requirements: [Electron notification documentation](https://www.electronjs.org/docs/latest/tutorial/notifications).

## Verification

- 235/235 regression tests passed, zero skipped.
- Packaged restart test paused on a question, closed/reopened the app, replied through the real renderer/IPC, resumed the original task once and passed its real checker.
- Packaged component UI test also verified replying from the normal composer, preserving the task ID and recording one user answer. Existing routing/settings/account-review cancellation checks passed.
- Windows accepted the real notification delivery test. The registered shortcut targets the 0.17.1 executable and retains E:/agent/inferint/desktop-data.
- Package integrity: all 62 source files match. Implementation SHA-256: 8380b50b5bd55eef4af8cd9904767302c7cbdc0ae87ea29e18a8ede831a26187.

Evidence is under docs/qualification-0.17.1. No Windows account was created. The native worker binary is unchanged. The 0.17.0 endurance results are historical evidence for that version; a new four-hour model benchmark was not run for this focused update. Existing optional worker-account/isolation limitations remain as documented in RELEASE_0.17.0.md.

The 0.17.0 build is retained. The deployment receipt records the source/launcher backup location. Restart using Start-Inferint to load the update; real conversation and task data are preserved.