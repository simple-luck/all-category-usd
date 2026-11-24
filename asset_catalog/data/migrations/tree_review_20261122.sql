CREATE TABLE IF NOT EXISTS taxonomy_revisions (
  revision_id TEXT PRIMARY KEY,
  input_sha256 TEXT NOT NULL,
  approval_basis TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS taxonomy_revision_notes (
  revision_id TEXT NOT NULL REFERENCES taxonomy_revisions,
  category_id TEXT NOT NULL REFERENCES category_nodes,
  kind TEXT NOT NULL CHECK (kind IN ('family_boundary','proposal','structure_change')),
  details TEXT NOT NULL CHECK (json_valid(details)),
  PRIMARY KEY (revision_id, category_id, kind)
);

CREATE TABLE IF NOT EXISTS taxonomy_revision_overlaps (
  revision_id TEXT NOT NULL REFERENCES taxonomy_revisions,
  left_id TEXT NOT NULL REFERENCES category_nodes,
  right_id TEXT NOT NULL REFERENCES category_nodes,
  signal TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  PRIMARY KEY (revision_id, left_id, right_id),
  CHECK (left_id < right_id)
);
