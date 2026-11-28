-- Frozen pre-queue schema fixture; do not generate this from the current runtime.
PRAGMA user_version=1;
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE preferences (feature TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, provider TEXT, revision INTEGER NOT NULL DEFAULT 0);
CREATE TABLE provider_bindings (provider TEXT PRIMARY KEY, feature TEXT NOT NULL);
CREATE TABLE jobs (id TEXT PRIMARY KEY, source_key TEXT UNIQUE NOT NULL, feature TEXT NOT NULL, provider TEXT NOT NULL, revision TEXT NOT NULL, digest TEXT NOT NULL, effect TEXT NOT NULL, state TEXT NOT NULL, reason TEXT, receipt TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT, kind TEXT NOT NULL, detail TEXT NOT NULL, time INTEGER NOT NULL);
CREATE TABLE assets (id TEXT PRIMARY KEY, manifest TEXT NOT NULL, created INTEGER NOT NULL);
