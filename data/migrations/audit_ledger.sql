CREATE TABLE IF NOT EXISTS audit_cases (
  case_id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL,
  split TEXT NOT NULL CHECK(split IN ('definition','calibration','holdout')),
  snapshot_hash TEXT NOT NULL,
  rule_version TEXT NOT NULL,
  card_json TEXT NOT NULL CHECK(json_valid(card_json))
);
CREATE TABLE IF NOT EXISTS audit_labels (
  case_id TEXT NOT NULL REFERENCES audit_cases,
  reviewer TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('labeler','adjudicator')),
  label_json TEXT NOT NULL CHECK(json_valid(label_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,reviewer)
);
CREATE TABLE IF NOT EXISTS audit_opinions (
  case_id TEXT NOT NULL REFERENCES audit_cases,
  run_version TEXT NOT NULL,
  role TEXT NOT NULL,
  opinion_json TEXT NOT NULL CHECK(json_valid(opinion_json)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,run_version,role)
);
