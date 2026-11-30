import {readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {check, hash, open, rows} from '../shared/legacy.mjs';
import {findings, parseSpec} from '../shared/policy.mjs';
import {hasModelingGaps} from '../shared/spec-modeling.mjs';

const {values: options} = parseArgs({
  options: {db: {type: 'string'}, input: {type: 'string'}, out: {type: 'string'}}
});
check(options.db && options.input && options.out, '需要 --db、--input 和新的 --out 文件');
const input = JSON.parse(readFileSync(options.input, 'utf8'));
check(Array.isArray(input) && input.length > 0, '输入应为至少一条待审草稿');
const seen = new Set();

const db = open(options.db, {readOnly: true});
try {
  db.exec('BEGIN');
  const snapshot = findings(db);
  const assets = new Map(snapshot.evaluated.map(row => [row.asset.id, row]));
  const records = input.map(({asset_id, draft, evidence_notes}) => {
    check(!seen.has(asset_id), '重复草稿 ID '+asset_id);
    seen.add(asset_id);
    const row = assets.get(asset_id);
    check(row && row.category, '缺少已登记资产或类别 '+asset_id);
    check(typeof draft === 'string' && typeof evidence_notes === 'string' && evidence_notes.trim(),
      '需要草稿路径及证据定位 '+asset_id);
    const bytes = readFileSync(resolve(dirname(options.input), draft));
    const draftHash = hash(bytes);
    const {meta, errors} = parseSpec(bytes);
    const modelingBlockers = hasModelingGaps(bytes) ? ['建模细节待补证'] : [];
    if (meta.asset_name !== asset_id) errors.push('asset_name 与 ID 不一致');
    if (meta.asset_type !== 'prop') errors.push('仅独立物品可通过');
    if (meta.category !== row.category.delivery_category) errors.push('category 与批准词表不一致');
    if (!row.q || meta.qcode !== row.q.qcode) errors.push('草稿 Q 未核准或不匹配');
    const publishedCandidate = snapshot.publishable.includes(row);
    return {
      asset_id, category_id: row.category.id, category_status: row.category.status, delivery_q: row.q?.qcode ?? null,
      asset_status: row.asset.status, canonical_id: row.asset.canonical_id,
      draft: {path: draft, sha256: draftHash, errors, matches_current: draftHash === row.spec?.sha256},
      current_spec: row.spec ? {version: row.spec.version, sha256: row.spec.sha256} : null,
      evidence: rows(db, 'SELECT id, url, locator, verified FROM evidence WHERE asset_id=? ORDER BY id', asset_id),
      evidence_notes,
      duplicate_signals: snapshot.pairs.filter(pair => pair.left_id === asset_id || pair.right_id === asset_id),
      gate: {current_blockers: row.blockers, draft_blockers:modelingBlockers, current_delivery_eligible: publishedCandidate,
        draft_delivery_eligible: publishedCandidate && errors.length === 0 && modelingBlockers.length === 0 && draftHash === row.spec?.sha256}
    };
  });
  writeFileSync(options.out, JSON.stringify({
    mode: 'read_only_draft_review', critical: snapshot.critical, catalog_counts: snapshot.counts, records
  }, null, 2)+'\n', {flag: 'wx'});
  console.log(JSON.stringify({
    records: records.length, invalid_drafts: records.filter(record => record.draft.errors.length).length,
    draft_delivery_eligible: records.filter(record => record.gate.draft_delivery_eligible).length
  }));
  if (snapshot.critical.length || records.some(record => record.draft.errors.length)) process.exitCode = 1;
} finally {
  db.close();
}

