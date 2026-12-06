CREATE TABLE sync_log (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'failed')),
  details TEXT
) STRICT;

CREATE INDEX sync_log_finished_at ON sync_log (finished_at DESC);
