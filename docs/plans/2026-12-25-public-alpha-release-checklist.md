# Inferint — Public alpha release checklist  
  
**Current verdict: Not ready for public distribution yet, but ready for dedicated release engineering.**  
  
I rechecked the actual repository, installed artifacts and executable release checker.  
  
| Current state | Result |  
|---|---|  
| Repository version | 0.54.4 |  
| Latest commit | `0c27447` |  
| Changes since previous review | None |  
| Working tree | Clean |  
| Latest cached alpha installer | December 19 |  
| Latest source changes | December 24 |  
| Previously verified packaging/setup tests | 56 passed |  
| Release checks matching latest cached alpha | 1 of 516 |  
  
The remaining 515 release checks consist of 508 unknown results and seven without matching receipts. These are evidence gaps, not 515 software defects.  
  
## Exactly what I would require before public alpha  
  
I would target **Linux x64, Ubuntu 24.04, local AI functionality first**. This is my recommended release scope.  
  
### 1. Independent installation  
  
- [ ] Build a fresh DEB package from the current release revision.  
- [ ] Build a portable TAR.GZ distribution if advertised.  
- [ ] Install without requiring Git, Node.js, npm, Python or a .NET SDK from the user.  
- [ ] Launch from the desktop application menu.  
- [ ] Operate independently of the development repository.  
- [ ] Include application icons, version information and dependency notices.  
- [ ] Publish a SHA-256 checksum for each downloadable artifact.  
  
### 2. First-run experience  
  
- [ ] Detect available hardware correctly.  
- [ ] Detect existing supported inference servers.  
- [ ] Recommend a model that fits available resources.  
- [ ] Explain download size, requirements and licensing.  
- [ ] Install and verify the inference engine through the GUI.  
- [ ] Download and verify the selected model.  
- [ ] Start the inference engine automatically after approval.  
- [ ] Produce a real AI response without terminal interaction.  
- [ ] Allow cancellation and retry throughout installation.  
  
**Acceptance test:** Someone unfamiliar with Inferint can get their first answer without assistance.  
  
### 3. Everyday reliability  
  
- [ ] Save and reopen conversations.  
- [ ] Restart Inferint without repeating setup.  
- [ ] Restart the computer and resume using Inferint.  
- [ ] Operate offline after local models are installed.  
- [ ] Cancel an active generation reliably.  
- [ ] Switch between installed models.  
- [ ] Recover from an inference server crash.  
- [ ] Close without leaving unintended processes or GPU allocations behind.  
- [ ] Preserve existing user data after an unexpected application termination.  
  
### 4. Optional functionality  
  
Every feature visible to public testers must either work within its advertised scope or clearly explain its availability.  
  
- [ ] Speech input and output.  
- [ ] Image understanding.  
- [ ] Image generation.  
- [ ] Document ingestion.  
- [ ] Memory and retrieval.  
- [ ] Web research.  
- [ ] Coding and tool execution.  
- [ ] Scheduling and automation.  
- [ ] External messaging channels.  
- [ ] Remote access.  
  
I would accept experimental labels and disabled features. Missing optional components must never prevent basic local chat from working.  
  
### 5. Security and privacy  
  
This is the additional scrutiny I would apply when moving from personal use to **public** distribution.  
  
- [ ] Credentials stored using protected system storage.  
- [ ] No credentials exposed in logs, diagnostics or exported backups.  
- [ ] Remote access disabled by default.  
- [ ] Network services restricted to intended interfaces.  
- [ ] No unauthorized file modifications or command execution.  
- [ ] Explicit approval for permission escalation.  
- [ ] YOLO mode disabled by default.  
- [ ] Downloaded executables and models verified before use.  
- [ ] Existing external inference servers never stopped without authorization.  
- [ ] External channel replies isolated to their intended recipients.  
- [ ] No known unresolved critical security or data-loss defects.  
  
**Known issue:** The current channel response implementation can distribute an answer across multiple channels attached to one conversation. I would fix that or disable external channels for the public alpha.  
  
### 6. Failure handling and repair  
  
- [ ] Interrupted model downloads can be safely retried.  
- [ ] Corrupted installations can be repaired.  
- [ ] Insufficient disk space produces an actionable message.  
- [ ] Insufficient RAM or VRAM produces a useful recommendation.  
- [ ] Occupied ports are handled without disrupting other applications.  
- [ ] Missing dependencies are identified clearly.  
- [ ] Invalid settings can be reset safely.  
- [ ] Failed startup offers a recovery path.  
- [ ] Users can export redacted diagnostics for support.  
  
### 7. Upgrade and uninstall  
  
- [ ] Upgrade an existing installation without losing conversations.  
- [ ] Preserve downloaded models and settings during upgrades.  
- [ ] Recover from an unsuccessful upgrade.  
- [ ] Uninstall cleanly.  
- [ ] Allow users to retain or explicitly remove their personal data.  
- [ ] Remove application-owned startup services when appropriate.  
  
Automatic updates are unnecessary for the first public alpha.  
  
### 8. Actual release qualification  
  
I would require the following tests against **the exact installer being distributed**.  
  
| Test | Minimum acceptance |  
|---|---|  
| Clean Ubuntu installation | Pass |  
| Second independent machine | Pass |  
| CPU-only inference | Pass |  
| Advertised GPU configurations | Pass |  
| Installation through first answer | Pass |  
| Offline restart | Pass |  
| Computer reboot | Pass |  
| Forced application termination | No data loss |  
| Forced inference engine termination | Recoverable |  
| Interrupted model download | Recoverable |  
| Extended operation | 8 hours without unrecoverable failure |  
| Repeated chat requests | 100 completed requests without application failure |  
| Installation upgrade | User data preserved |  
| Uninstall and reinstall | Pass |  
| Applicable automated regression suite | No unexplained failures |  
  
The eight-hour and 100-request thresholds are my recommended public-alpha acceptance criteria, rather than existing repository requirements.  
  
### 9. Public-facing release material  
  
- [ ] Download location.  
- [ ] Minimum and recommended hardware specifications.  
- [ ] Supported operating systems.  
- [ ] Installation instructions.  
- [ ] First-run instructions.  
- [ ] Known limitations.  
- [ ] Privacy and local-data explanation.  
- [ ] Model and third-party licensing information.  
- [ ] Clear alpha stability warning.  
- [ ] Bug reporting mechanism.  
- [ ] Recovery and uninstall instructions.  
  
## What I would explicitly defer  
  
These would **not** prevent me from releasing an otherwise reliable public alpha.  
  
- Windows parity.  
- Additional messaging platforms.  
- Fully autonomous browser operation.  
- Advanced multi-agent orchestration.  
- Cloud synchronization.  
- Complete machine redeployment.  
- Automatic application updates.  
- Additional model providers.  
- Fully autonomous model discovery and adoption.  
- Completion of every experimental feature.  
- Every historical release inventory entry, provided exclusions are explicitly reviewed and documented.  
  
## My recommended release sequence  
  
| Phase | Objective |  
|---|---|  
| **1. Freeze** | Stop adding features and identify the candidate revision. |  
| **2. Package** | Produce a current independent installer. |  
| **3. Harden** | Resolve installation, security, recovery and reliability problems. |  
| **4. Qualify** | Test the exact distribution on independent machines. |  
| **5. Private alpha** | Give it to 3–5 people without walking them through installation. |  
| **6. Public alpha** | Publish after resolving release-blocking findings. |  
  
## My final acceptance standard  
  
I would be comfortable recommending public distribution when a stranger can:  
  
> Download Inferint, install it, select and run a local model, have a productive conversation, close the application, reboot their computer, reopen it offline and continue working — without contacting you, opening a terminal or risking their existing data.  
  
That is the finish line I would use for the first public alpha. Additional functionality can mature through subsequent releases.  
