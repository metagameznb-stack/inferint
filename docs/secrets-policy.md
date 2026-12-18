# Inferint secrets policy and contract (default)

Status: **default policy.** Applies to every credential-shaped value — passwords,
API keys, tokens, session cookies, private keys — and to any username / account
id / other identifiable info used for access.

The goal is absolute: a secret is **never anywhere it could be leaked**. The
primary control is keeping secrets out of leaky places in the first place;
redaction is only a backstop.

## 1. Single source of truth
A secret lives only in the OS-protected vault (`SecretStorage` → safeStorage /
DPAPI / gnome-libsecret / kwallet), referenced by a stable, **non-secret alias**
(`kind:id`). No secret is ever a literal in source, config, fixtures, snapshots,
or committed data files. The aliased indirection layer is
`src/storage/secret-vault.cjs` (`SecretVault`).

## 2. Where a secret MAY appear
- Encrypted at rest in the vault (and only there).
- Transiently in memory at the point of use.
- In a child process's **owner-only spawn environment** for a local server
  (e.g. `LLAMA_API_KEY`), or a loopback `Authorization: Bearer` header.

## 3. Where a secret must NEVER appear
- Process argv — `/proc/<pid>/cmdline` is world-readable.
- Long-lived environment variables, shell history, or launch scripts.
- Logs, the audit ledger (`actions-*.jsonl`), the diagnostic journal, error
  messages, stack traces, or any persisted artifact.
- URLs or query strings (e.g. `?api_key=`), or correlation/session identifiers.
- Test fixtures, recorded evidence, or anything committed to the repo.

## 4. Point-of-use only
Decrypt a secret only at the moment and place it is consumed. Never cache it in
a module-scope variable, never echo it, never log it. `SecretVault.get(alias)`
is the only path that returns a value; `aliases()` / listing returns names only.

## 5. Identifiable info is secret-adjacent
Usernames, account ids and other access-identifying info are stored in the
vault, redacted in logs/ledger, and never used as correlation ids.

## 6. Defense in depth (backstop, not the control)
`audit()` strips absolute paths, credential-shaped tokens and secret-shaped query
params (`redactQuerySecrets`); `clean()` reduces base URLs to origin and omits
path/credential content. These catch mistakes — they are not a license to place
secrets in leaky spots.

## Contract (enforced)
- `SecretVault` API: `put(alias, secret)`, `get(alias)`, `has(alias)`,
  `remove(alias)`, `aliases()`. Aliases must be non-secret `kind:id` identifiers.
- Values are returned only by `get()`; enumeration never exposes values.
- Persistence is owner-only (0600) and stores ciphertext handles, never plaintext.

## Regression guards
- `test/secret-vault.test.cjs` — vault indirection: values only via `get()`,
  enumeration/listing/persisted file never contain the secret.
- `test/secret-delivery.test.cjs` — local-server keys go in `LLAMA_API_KEY` env
  (never argv) for embeddings + vision; audit query-secret redaction.