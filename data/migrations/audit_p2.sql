CREATE TABLE p2_partition (id INTEGER PRIMARY KEY CHECK(id=1), partition TEXT NOT NULL CHECK(partition IN ('development','holdout')),
  lane TEXT NOT NULL CHECK(lane IN ('review','reference')));
CREATE TABLE p2_references (
  case_id TEXT NOT NULL REFERENCES audit_cases, case_hash TEXT NOT NULL, binding_hash TEXT NOT NULL,
  reviewer TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('labeler','adjudicator')),
  payload TEXT NOT NULL CHECK(json_valid(payload)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(case_id,binding_hash,reviewer)
);
CREATE TABLE p2_calls (
  run_id TEXT NOT NULL, case_id TEXT NOT NULL REFERENCES audit_cases, role TEXT NOT NULL,
  attempt INTEGER NOT NULL, request TEXT NOT NULL CHECK(json_valid(request)),
  result TEXT CHECK(json_valid(result)), error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(run_id,case_id,role,attempt)
);
