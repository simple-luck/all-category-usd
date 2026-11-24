CREATE TABLE IF NOT EXISTS audit_workbench_events(
  id INTEGER PRIMARY KEY,
  case_id TEXT NOT NULL,
  original_case_id TEXT NOT NULL REFERENCES audit_cases,
  reviewer TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','submitted','needs_evidence','finalized')),
  revision INTEGER NOT NULL,
  rule_version TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  spec_sha256 TEXT,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(case_id,reviewer,revision)
);
CREATE TABLE IF NOT EXISTS audit_workbench_progress(
  reviewer TEXT NOT NULL,
  view TEXT NOT NULL CHECK(view IN ('development','holdout')),
  case_id TEXT NOT NULL,
  PRIMARY KEY(reviewer,view)
);
