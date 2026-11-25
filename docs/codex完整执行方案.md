# Codex Implementation Brief — Daily Object Taxonomy / 100k Spec Pipeline (方案 B)

> 历史生产方案 B，用于追溯旧 P0–P7 阶段。当前状态和下一步见[状态页](STATUS.md)，正式业务要求见[索引](INDEX.md)。

## 0. Authority and safety
Read first: `bulk-asset-spec-requirements(1)(3).md`, `category_tree (2)(2).html`, `问题清单.txt`, and repository-local `asset-spec.md` if present. The requirements file is the top authority. When absent, do not invent additional binding spec fields or change output template. This document specifies design/implementation tasks, **not preapproved classification/Q changes**.

Do not destroy, overwrite, or automatically replace source HTML, original Markdown, asset IDs, legacy Q references, evidence URLs or old paths. No destructive DB migrations. No automatic approval of semantic Q mappings; internet unavailability must result in `pending`, not invented Q IDs. Work offline first; network lookups optional and cached. Do not bulk-generate 100k specs in this refactor. Do not mark old 119 specs `accepted` without review.

## 1. Expected output / directory skeleton
```
asset_catalog/
  README.md
  docs/DECISIONS.md
  docs/TAXONOMY_RULES.md
  docs/WORKFLOW.md
  data/raw/source.html                 # exact immutable original copy
  data/raw/source.sha256
  data/raw/legacy_catalog.json        # lossless JSON extracted from script#catalog-data
  data/catalog.sqlite                 # canonical mutable database (schema+version)
  data/migrations/                   # versioned SQL and manual mappings
  data/reviews/category_migration.csv
  data/reviews/qcode_review.csv
  data/reviews/scope_review.csv
  data/reviews/duplicate_review.csv
  data/reviews/asset_migration.csv
  data/exports/                      # derived JSON, manifest, specs
  src/catalog/{extract,db,migrate,validate,score,capacity,candidates,dedupe,specs,review,publish,render}.py
  templates/spec_template.md
  tests/{test_import,test_taxonomy,test_qcodes,test_dedup,test_spec,test_accounting,test_publish}.py
  reports/{inventory,migration,quality,coverage,pilot}.md
  site/                              # generated browser, never source of truth
```
Paths may adapt to existing repo structure, but preserve the logical boundaries. Prefer Python stdlib + sqlite3 + BeautifulSoup if installed; record exact dependencies in pyproject.toml or requirements.txt. Import must accept `--input` paths, not hard-code upload filename.

## 2. Data model and invariants
Tables / key fields (adapt names but retain semantics):

**category_nodes**: `category_id PK`, `name_zh`, `name_en_nullable`, `parent_id FK`, `node_kind ENUM(group,object_type,legacy_subtype)`, `status ENUM(candidate,approved,excluded,needs_review,deprecated)`, `definition_in`, `definition_out`, `aliases_json` (synonyms only), `legacy_id`, `version`, `created_at`, `updated_at`. Keep unique primary tree parent; never infer type from depth. Only approved `object_type` may be assigned production tasks. Node may have children in display tree but can itself own assets; legacy subtype nodes do not accept new jobs.

**category_mappings**: `legacy_category_id`, `target_category_id nullable`, `action ENUM(keep,promote,merge_to_subtype,move,exclude,review)`, `subtype_label nullable`, `rationale`, `approval_status`, `reviewer`, `reviewed_at`, `rule_version`; record every old category including groups.

**wikidata_mappings**: `mapping_id`, `category_id`, `candidate_qcode nullable`, `relation ENUM(exact,broader,narrower,related,unknown)`, `evidence_label`, `evidence_description`, `evidence_url`, `verification_status ENUM(unchecked,verified,rejected,needs_review)`, `is_approved_delivery`, `reviewer`, `reviewed_at`, `checked_at`. Preserve *separate* `legacy_node_qcode`, `legacy_wikidata_match`, `legacy_spec_qcode`. Unique approved delivery Q may map to several categories when semantically valid, but do not auto-merge categories solely by Q. A single category may require review of per-asset Q if it spans Wikidata semantic boundaries.

**assets**: `asset_id PK`, `legacy_asset_id`, `title_zh`, `primary_category_id FK nullable until resolved`, `legacy_leaf_id`, `subtype`, `tags_json`, `scope_status ENUM(unknown,in_scope,out_of_scope,needs_review)`, `production_status ENUM(prototype,candidate,approved_candidate,spec_draft,qa_failed,qa_passed,accepted,rejected,duplicate)`, `canonical_asset_id FK nullable`, `real_world_identity`, `distinctive_features_json`, `differentiator_text`, `source_identity_internal`, `asset_boundary_description`, `created_at`, `updated_at`. Canonical pointer graph must be acyclic; a canonical target must exist. All cross-category candidates participate in duplicate search. Exactly one active canonical asset counts as accepted.

**evidence**: `evidence_id`, `asset_id FK`, `url`, `source_title`, `manufacturer_model_internal_nullable`, `retrieved_at`, `locator`, `claims_json`, `verified_by`, `verification_status`; keep brand/product identifiers internally for provenance, strip from public spec prose when required.

**spec_versions**: `spec_id`, `asset_id FK`, `version_num`, `markdown`, `content_sha256`, `legacy_source_archive`, `legacy_source_path`, `raw_spec_qcode`, `current_delivery_qcode nullable`, `validation_status`, `created_at`; uniqueness `(asset_id,version_num)`; preserve exact original bytes via separate archival files or raw field. Parse required YAML fields `asset_name`, `asset_type`, `category`, `qcode`; do not change imported content merely to normalize formatting.

**reviews**: `review_id`, `subject_type`, `subject_id`, `spec_sha256 nullable`, `decision ENUM(approved,rejected,needs_changes)`, `reason`, `reviewer`, `reviewed_at`, `rule_version`; accept only when `reviews.spec_sha256 == current spec_versions.content_sha256` and all foreign keys, scope, Q, uniqueness and content checks pass. Any spec update invalidates old acceptance automatically.

**pilot_samples**: `sample_id`, `category_id FK`, `sampling_rule`, `seed`, `search_time_minutes`, `source_scope`, `raw_candidates`, `eligible_candidates`, `evidence_ref`, `exclusions_json`, `review_status`, `sample_batch`. Persisted; never browser-only. Recompute sample after changing taxonomy; do not carry old 72/1695 estimator as current.

**run_logs**: `job_id`, `job_type`, `input_hash`, `rule_version`, `status`, `error_message`, `started_at`, `finished_at`; repeated jobs must be idempotent with checkpoint/resume.

## 3. Formal policy to implement as deterministic checks + human queues
1. **Scope**: daily domestic and adjacent public usage; stable rigid forms. Exclude soft-body dominant clothing, textiles, nets, pliable bags, and deformation-driven use. Permit rigid furniture with minor fixed pads and rigid approximation of food/indoor potted plant by explicit exemption. Gray areas -> needs_review.
2. **Asset boundary**: counts represent complete independently useful modeled objects, not parts. Removable lids/doors/caps remain within parent spec and can be modeled as separate interacting rigid bodies. Only standalone normal-world functional units get category/asset identity; unusual replacement parts require explicit human approval. A collection/kit does not automatically create a new count for its already-counted members.
3. **Taxonomy**: object-type granularity (笔/椅子/杯/微波炉 etc). Named subtypes (钢笔/荧光笔/折叠椅/带盖杯) usually convert to `subtype`/feature. Don't over-collapse chalk, crayon, paintbrush, pen etc unless ontology and utility genuinely justify it. A category needn't be leaf to own items. One primary category + multiple tags. Aliases must mean synonyms, not specific types.
4. **Qcode**: verify Wikidata semantic entity per delivery scope. Never simply promote all child Q values to parent's Q or assign parent's Q to incompatible products. Q can be null in staged data, not in accepted published artifacts. Preserve separate reference/candidate/approved Q. Existing frontmatter may be patched only after reviewed mapping, with diffs and provenance.
5. **Variant distinctiveness**: must have real-world evidence AND meaningful reproducible shape, structural, physical dimension, material-function or interaction difference. Color-only, logo, brands, different states, random size jitter, duplicate listings and near-synonymous titles aren't distinct. Require textual explanation of novelty relative to closest existing asset. Human review ambiguous pairs.
6. **Scores**: 1–5 only after in-scope approved category, with explicit notes on frequency, interaction, simulation feasibility, and observed diversity. Score ≠ hard quota.
7. **Spec**: preserve current 4 required frontmatter fields and sections; sections `交互`, `关键约束` required; `参考依据` optional per requirement but provenance must exist internally for countable new variants. Physics claims must not promise unsupported cutting, fluid, cloth, writing/erasing effects.
8. **State/accounting**: `registered`, `has_spec`, `candidate_approved`, `accepted`, `published` are distinct measures; never infer acceptance from text presence. Scope/Q/review status derived from current records; fail closed on broken references.

## 4. Migration phases with deliverables
### P0 — inventory, no mutations
- Locate exact `script#catalog-data` in HTML via parser. Parse `schema_version`, `category_nodes`, `items`, incl full Markdown and evidence URLs. Store exact JSON, sha256 of HTML, snapshot metadata.
- Assert initial snapshot baseline `1909 categories = 214 group +1695 leaf`, `135 items =119 stage=spec +16 stage=prototype`; initial source figures, not target post-migration invariant.
- Generate `reports/inventory.md`, list absent/extra fields and stage inconsistencies. Do NOT modify HTML.
### P1 — schema/roundtrip
- Build SQLite DDL + constraints + typed repository API, archive imported Markdown byte-for-byte. Import all records with stable IDs and legacy Q provenance; create every category map as pending-review, except no-op low-risk maps may be marked proposed (not approved).
- Export deterministic JSON; test import/export/import invariance, newline handling, frontmatter and Chinese Unicode.
### P2 — migration proposal generation
- Generate `category_migration.csv` for **every 1909 old node**; include `legacy_id,name,old_kind,old_parent,old_qcode,old_ref_qcode,proposed_action,proposed_target,subtype,reason,confidence,review_status,asset_count`.
- Action candidates: `C021 promote`; `C059-C072 merge_to_subtype or review`, especially C070/C071/C072 review; `C383/C384/C390 chair-family review`; `C492` scope-name mismatch; `C178` Q mismatch with triangular scale asset; accessory, kit, food/packaging, soft-body groups to review. Not blanket approvals.
- Generate `asset_migration.csv` for each 135 old item: `asset_id,legacy_leaf_id,proposed_category_id,legacy_spec_qcode,proposed_qcode,subtype,reason,review_status`. Preserve data even for out-of-scope candidates.
- Produce before/after tree **proposal**, counts of keep/promote/merge/move/exclude/review; report exact list of affected asset IDs and original Q.
### P3 — Q mapping and evidence
- Provide optional Wikidata lookup CLI with HTTP cache, retries, quotas; offline mode only uses source-provided candidate Q. Capture label, description, hierarchy evidence and verification timestamp. No LLM-only numeric Q assertion. Populate `qcode_review.csv`; human approves mappings.
- Specific conflict regression: `ruler_triangular_scale` old spec Q104555 vs tree C178 Q1257896 must stay unresolved until reviewed. Detect old spec Q missing on category and Q semantic mismatch.
### P4 — validation / QA / accounting
- Implement validators: reference integrity, hierarchy acyclicity, no ID collision, canonical graph acyclicity, required MD fields, complete nontrivial body, status-content consistency, existing approved Q, in-scope category, audit acceptance tied to current sha256, unique publish path.
- Reproduce and fix four legacy failure modes: (a) missing body marked accepted, (b) nonexistent leaf silently ignored, (c) duplicate points to missing canonical, (d) rejected canonical still accumulates prior accepted alias count.
- Produce `quality.md` showing error counts by severity and remediation queues; no silent loss.
### P5 — browser UI as a materialized view
- Generate static site from SQLite API/JSON snapshot, not hand-maintained HTML. Support tree search, synonyms vs subtype, old→new mapping, Q state, range/score, per-asset provenance, review queues, audit status, counts dynamically computed. Keep pages paginated or lazy-loaded. Browser edits must invoke dedicated import/review command or backend, not mutate independent HTML state.
- Retain legacy pilot TSV as archived input only; new sampled results persisted to DB and included in JSON export.
### P6 — pilot production
- Approve small, representative sample across pen/chair/cup/food/electronics; gather 5–10 real candidates per approved category (configurable) from multiple sources, demonstrate cross-category duplicate check, variant differentiators, spec drafting with existing template, validators and human review. Not 10k/100k generation yet.
- Pilot capacity: stratified sample after taxonomy acceptance; record duration, source scope, raw vs dedup counts and acceptance. No hard-coded 59/category allocation.
### P7 — publishing
- Export ONLY current approved & in-scope & Q-verified & canonical & spec-sha-reviewed items to `exports/specs/Qxxxxx/asset_name.md`.
- Manifest `asset_id,category_id,qcode,relative_path,sha256,spec_version,review_id,source_ids`; reject collisions.
- Assert `manifest count == unique exported files == accepted publishable canonical assets` and no rejected/deprecated/unverified Q record is published. Generate integrity report.

## 5. CLI workflows
```
python -m catalog extract --input "category_tree (2)(2).html" --out data/raw/legacy_catalog.json
python -m catalog init-db --db data/catalog.sqlite
python -m catalog import-legacy --input data/raw/legacy_catalog.json --db data/catalog.sqlite
python -m catalog audit --db data/catalog.sqlite --out reports/inventory.md
python -m catalog propose-migration --db data/catalog.sqlite --out data/reviews/
python -m catalog validate --db data/catalog.sqlite --strict
python -m catalog render-site --db data/catalog.sqlite --out site/
python -m catalog pilot-sample --db data/catalog.sqlite --seed 20261121 --out data/reviews/
python -m catalog publish --db data/catalog.sqlite --out data/exports/ --dry-run
pytest -q
```
Implement commands with `--help`, explicit exit codes (0 success, nonzero validation/publish failure), no hidden network calls, deterministic report ordering. Approval command must be explicit, recorded and idempotent, e.g. `review import --input reviewed.csv --reviewer reviewer_id`. Dry-run must not mutate approved data.

## 6. Test acceptance contract
- Baseline source extraction counts match and every one of 135 asset IDs/maps survives.
- For each of 119 original spec entries, original `markdown` text and metadata are recoverable exactly; no truncation.
- Every old category has a mapping row; every changed/moved asset links old→new.
- No automatic Q approval simply because Q exists; every unknown/conflicting Q in queue.
- Changing accepted spec content invalidates old acceptance; accepted missing Markdown always fails.
- Unknown category, invalid parent, cyclic duplicate pointer fail with human-readable diagnostics and nonzero status.
- No duplicate via alternate category/prototype/alias/kit increases accepted counts.
- Soft dominant candidate cannot publish without explicit exception (only food/indoor potted plants exception in policy); attached small soft pieces alone do not exclude rigid product.
- Cap/lid/door included as parts under their original product; no automatically generated separate product record.
- `publish --dry-run` prints specific blockers, and actual publish refuses without explicit reviewed mappings.
- Site counts come from DB/query output, not HTML constants. HTML dataset size does not scale linearly with 100k full spec Markdown bodies.

## 7. Reporting / handoff to user
In a final `WORKLOG.md` state: files changed, inventory results, proposals (not approvals), example pen/chair/scope mapping, unresolved semantic review counts, tests passed/failed, commands to reproduce, next human decisions, and evidence of zero source data loss. Do not claim all 1,695 leaves should merge or all 119 specs are accepted. Commit in independent checkpoints for rollback.

## 8. Execution order and stop conditions
Work serially P0→P1→P2→P3→P4→P5→P6→P7, but **stop before applying semantic/category/Q decisions that require human approval**. Create implementation and review queue fully; demonstrate using tentative views and mock approvals for tests. User can approve classifications after seeing CSV reports. Prioritize lossless migration/validation over new search/generation/dashboard polish.
