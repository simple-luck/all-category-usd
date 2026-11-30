CREATE TABLE IF NOT EXISTS source_snapshot(
  id INTEGER PRIMARY KEY CHECK(id=1), html_sha256 TEXT NOT NULL, json_sha256 TEXT NOT NULL,
  schema_version INTEGER NOT NULL, payload BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS category_nodes(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT REFERENCES category_nodes DEFERRABLE INITIALLY DEFERRED,
  kind TEXT NOT NULL CHECK(kind IN ('group','object_type','legacy_subtype','unclassified')),
  status TEXT NOT NULL CHECK(status IN ('needs_review','approved','excluded','deprecated')),
  definition_in TEXT, definition_out TEXT, delivery_category TEXT, synonyms TEXT NOT NULL DEFAULT '[]',
  legacy_kind TEXT, legacy_qcode TEXT, legacy_match TEXT, original TEXT, ordinal INTEGER UNIQUE,
  CHECK(parent_id IS NULL OR parent_id <> id)
);
CREATE TABLE IF NOT EXISTS category_mappings(
  legacy_id TEXT PRIMARY KEY REFERENCES category_nodes, proposed_action TEXT NOT NULL,
  proposed_target TEXT REFERENCES category_nodes, subtype TEXT, rationale TEXT NOT NULL, confidence TEXT NOT NULL,
  approved_action TEXT, approved_target TEXT REFERENCES category_nodes, approved_subtype TEXT,
  review_id INTEGER REFERENCES reviews
);
CREATE TABLE IF NOT EXISTS assets(
  id TEXT PRIMARY KEY, title TEXT NOT NULL, legacy_leaf_id TEXT REFERENCES category_nodes,
  primary_category_id TEXT REFERENCES category_nodes, legacy_qcode TEXT, original TEXT, ordinal INTEGER UNIQUE,
  stage TEXT NOT NULL CHECK(stage IN ('prototype','spec','candidate')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','candidate_approved','rejected','duplicate')),
  scope TEXT NOT NULL DEFAULT 'pending' CHECK(scope IN ('pending','in_scope','out_of_scope')),
  traits TEXT, subtype TEXT, tags TEXT NOT NULL DEFAULT '[]', batch TEXT NOT NULL,
  identity TEXT, features TEXT, differentiator TEXT, canonical_id TEXT REFERENCES assets,
  CHECK(canonical_id IS NULL OR canonical_id <> id),
  CHECK((status='duplicate') = (canonical_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS components(
  asset_id TEXT NOT NULL REFERENCES assets, name TEXT NOT NULL,
  detachable INTEGER NOT NULL CHECK(detachable IN (0,1)),
  independent_rigid_body INTEGER NOT NULL CHECK(independent_rigid_body IN (0,1)),
  PRIMARY KEY(asset_id,name)
);
CREATE TABLE IF NOT EXISTS evidence(
  id INTEGER PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets, url TEXT NOT NULL,
  model TEXT, locator TEXT, verified INTEGER NOT NULL DEFAULT 0 CHECK(verified IN (0,1)),
  UNIQUE(asset_id,url)
);
CREATE TABLE IF NOT EXISTS spec_versions(
  asset_id TEXT NOT NULL REFERENCES assets, version INTEGER NOT NULL CHECK(version>0),
  markdown BLOB NOT NULL, sha256 TEXT NOT NULL, raw_qcode TEXT,
  source_archive TEXT, source_path TEXT, PRIMARY KEY(asset_id,version)
);
CREATE TRIGGER IF NOT EXISTS spec_immutable BEFORE UPDATE ON spec_versions
BEGIN SELECT RAISE(ABORT,'spec versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS spec_no_delete BEFORE DELETE ON spec_versions
BEGIN SELECT RAISE(ABORT,'spec versions are retained'); END;
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY, subject TEXT NOT NULL, subject_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected','needs_changes')),
  reviewer TEXT NOT NULL, reason TEXT NOT NULL, reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  rule_version TEXT NOT NULL, spec_version INTEGER, spec_sha256 TEXT, details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS q_mappings(
  id INTEGER PRIMARY KEY, category_id TEXT NOT NULL REFERENCES category_nodes, asset_id TEXT REFERENCES assets,
  qcode TEXT, origin TEXT NOT NULL, relation TEXT NOT NULL, evidence_url TEXT, evidence_label TEXT,
  evidence_description TEXT, verification TEXT NOT NULL DEFAULT 'unchecked',
  review_id INTEGER REFERENCES reviews,
  CHECK(verification IN ('unchecked','verified','rejected'))
);
CREATE UNIQUE INDEX IF NOT EXISTS q_source_unique ON q_mappings(category_id,ifnull(asset_id,''),origin,ifnull(qcode,''))
  WHERE origin <> 'delivery';
CREATE TABLE IF NOT EXISTS asset_mappings(
  asset_id TEXT PRIMARY KEY REFERENCES assets, proposed_category TEXT REFERENCES category_nodes,
  proposed_subtype TEXT, rationale TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS duplicate_decisions(
  left_id TEXT NOT NULL REFERENCES assets, right_id TEXT NOT NULL REFERENCES assets,
  pair_sha256 TEXT NOT NULL, review_id INTEGER NOT NULL REFERENCES reviews,
  PRIMARY KEY(left_id,right_id,pair_sha256), CHECK(left_id<right_id)
);
CREATE TABLE IF NOT EXISTS pilot_samples(
  batch TEXT NOT NULL, category_id TEXT NOT NULL REFERENCES category_nodes,
  seed INTEGER NOT NULL, source_scope TEXT NOT NULL, search_minutes REAL NOT NULL,
  raw_count INTEGER NOT NULL, eligible_count INTEGER NOT NULL, details TEXT NOT NULL,
  PRIMARY KEY(batch,category_id)
);
CREATE TABLE IF NOT EXISTS scores(
  category_id TEXT PRIMARY KEY REFERENCES category_nodes, value INTEGER NOT NULL CHECK(value BETWEEN 1 AND 5),
  frequency TEXT NOT NULL, interaction TEXT NOT NULL, feasibility TEXT NOT NULL, diversity TEXT NOT NULL,
  review_id INTEGER NOT NULL REFERENCES reviews
);
CREATE TABLE IF NOT EXISTS publications(
  asset_id TEXT NOT NULL, spec_version INTEGER NOT NULL, spec_sha256 TEXT NOT NULL,
  review_id INTEGER NOT NULL REFERENCES reviews, qcode TEXT NOT NULL, relative_path TEXT NOT NULL,
  published_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(asset_id,spec_version,review_id,qcode), FOREIGN KEY(asset_id,spec_version) REFERENCES spec_versions(asset_id,version)
);
CREATE TABLE IF NOT EXISTS run_logs(
  id INTEGER PRIMARY KEY, command TEXT NOT NULL, input_hash TEXT, rule_version TEXT NOT NULL,
  status TEXT NOT NULL, error TEXT, started_at TEXT NOT NULL, finished_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS assets_category ON assets(primary_category_id);
CREATE INDEX IF NOT EXISTS q_subject ON q_mappings(category_id,asset_id,id);
CREATE INDEX IF NOT EXISTS reviews_subject ON reviews(subject,subject_id,id);
PRAGMA user_version = 1;
