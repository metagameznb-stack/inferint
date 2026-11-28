-- Apply after runtime-v1.sql. Frozen pre-execution queue schema.
PRAGMA user_version=2;
CREATE TABLE queue_inbox (job_id TEXT PRIMARY KEY REFERENCES jobs(id), route_hash TEXT NOT NULL, body TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0, token_hash TEXT, lease_until INTEGER);
CREATE TABLE queue_outbox (id TEXT PRIMARY KEY, job_id TEXT UNIQUE NOT NULL REFERENCES queue_inbox(job_id), route_hash TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL, format TEXT NOT NULL, state TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0, token_hash TEXT, lease_until INTEGER, asset_id TEXT REFERENCES assets(id), created INTEGER NOT NULL, updated INTEGER NOT NULL);
