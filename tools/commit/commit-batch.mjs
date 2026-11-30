import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { backup, DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { findings } from '../shared/policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const json = data => JSON.stringify(data, null, 2) + '\n';
const die = message => { throw new Error(message); };

const { values: o } = parseArgs({ options: {
  batch: { type: 'string' },
  reviews: { type: 'string' },
  drafts: { type: 'string' },
  candidates: { type: 'string' },
  apply: { type: 'boolean' },
  preflight: { type: 'string' },
  actor: { type: 'string' },
  work: { type: 'string' },
}});

if (!o.batch || !o.reviews || !o.drafts) {
  die('用法：node tools/commit/commit-batch.mjs --batch <id> --reviews <review-results.json> --drafts <dir> [--candidates <json>] [--apply --preflight <receipt.json>] [--actor <name>] [--work <dir>]');
}

const batchDir = join(root, 'data', 'batches', o.batch);
const taskPath = join(batchDir, 'task.json');
const ledgerPath = join(batchDir, 'ledger.ndjson');
if (!existsSync(taskPath) || !existsSync(ledgerPath)) die(`批次 ${o.batch} 缺少 task.json 或 ledger.ndjson`);

const task = read(taskPath);
const sourceDb = resolve(root, task.completion.source_db);
if (!existsSync(sourceDb)) die(`正式库不存在：${sourceDb}`);

const ledgerRows = readFileSync(ledgerPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
const committed = new Set(ledgerRows.filter(row => row.phase === 'committed').map(row => row.asset_id));
const readyInLedger = new Set(ledgerRows.filter(row => row.phase === 'ready_for_b1').map(row => row.asset_id));

const results = read(o.reviews);
if (results.mode !== 'vertex') die(`复审结果必须来自真实双角色复审，当前 mode=${results.mode}`);
if (!Array.isArray(results.results)) die('复审结果缺少 results 数组');

const draftsDir = resolve(o.drafts);
const candidateById = new Map((o.candidates ? read(o.candidates) : []).map(item => [item.asset_id, item]));

const approval = results.results.filter(item => {
  if (item.status !== 'ready_for_b1') return false;
  if (committed.has(item.asset_id)) return false;
  if (readyInLedger.size && !readyInLedger.has(item.asset_id)) return false;
  return true;
});
if (!approval.length) die('没有可提交的款：账本无 ready_for_b1，或对应款已 committed');
if (new Set(approval.map(item => item.asset_id)).size !== approval.length) die('复审结果存在重复 asset_id');

const currentHash = hash(readFileSync(sourceDb));
if (results.source_sha256 !== currentHash) die(`正式库快照已变化：复审时 ${results.source_sha256}，当前 ${currentHash}`);
if (existsSync(sourceDb + '-wal')) die('正式库存在未合并的 -wal，请先关闭写入进程');

if (o.apply) {
  if (!o.preflight) die('--apply 必须配合 --preflight <preflight 回执>');
  if (process.env.PRODUCTION_COMMIT_APPROVED !== o.batch) {
    die(`写库需要批次级授权：PRODUCTION_COMMIT_APPROVED=${o.batch}`);
  }
  const pre = read(o.preflight);
  if (pre.mode !== 'isolated') die('preflight 回执 mode 必须为 isolated');
  if (pre.batch !== o.batch) die('preflight 回执批次不一致');
  if (pre.source_before !== currentHash) die('preflight 后正式库已变化，请重新 preflight');
  const preIds = pre.list.map(row => row.id).sort().join(',');
  const nowIds = approval.map(item => item.asset_id).sort().join(',');
  if (preIds !== nowIds) die('preflight 与实际提交名单不一致');
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const work = resolve(o.work ?? join(batchDir, 'runs', `commit-${stamp}`));
mkdirSync(work, { recursive: true });

const beforeCopy = join(work, 'before.sqlite');
{
  const reader = new DatabaseSync(sourceDb, { readOnly: true });
  try { await backup(reader, beforeCopy); } finally { reader.close(); }
}
const acceptedBefore = findingsOf(beforeCopy);
const target = o.apply ? sourceDb : beforeCopy;

const actor = o.actor ?? (o.apply ? 'production_commit' : 'production_commit_sandbox');
const checks = { asset_boundary: true, brand_free: true, physics: true, source_claims: true };
const defaultTraits = { boundary: 'standalone', independentUse: true, usage: 'daily', material: 'rigid_minor_soft', interaction: 'rigid', living: 'none', exception: 'none' };

const probe = new DatabaseSync(target, { readOnly: true });
const existing = new Set(probe.prepare('SELECT id FROM assets').all().map(row => row.id));
probe.close();

const prepared = [];
const blocked = [];
for (const item of approval) {
  const id = item.asset_id;
  try {
    const draftPath = join(draftsDir, id + '.md');
    if (!existsSync(draftPath)) throw new Error(`缺少草稿 ${draftPath}`);
    const markdown = readFileSync(draftPath, 'utf8');
    if (hash(markdown) !== item.spec_sha256) throw new Error('草稿哈希与复审记录不一致');

    const last = item.rounds?.at(-1);
    if (!last) throw new Error('复审记录缺少最后一轮');
    for (const role of ['reviewer', 'skeptic']) {
      const opinion = last.opinions?.[role];
      if (opinion?.decision !== 'pass') throw new Error(`缺少 ${role} 通过意见`);
      if (!Object.keys(checks).every(key => opinion.checks?.includes(key))) throw new Error(`${role} 未确认全部四项检查`);
    }

    const evidence = [];
    for (const [url, refs] of Map.groupBy(last.evidence ?? [], ref => ref.url)) {
      evidence.push({ url, locator: [...new Set(refs.map(ref => ref.locator))].join(' / ') });
    }
    if (!evidence.length) throw new Error('复审记录缺少证据来源');

    const candidate = candidateById.get(id);
    const isNew = !existing.has(id);
    if (isNew && !candidate) throw new Error('新候选需要 --candidates 提供元数据');

    prepared.push({
      id, item, markdown, evidence, isNew, candidate,
      bound: last.key ?? null,
      assetDecision: isNew ? {
        subject: 'asset', id, decision: 'approved', category: candidate.category,
        traits: candidate.traits ?? defaultTraits,
        identity: candidate.identity ?? `${candidate.title} / ${candidate.model}`,
        features: candidate.features ?? { structure: candidate.facts[0].text, interaction: candidate.facts[1].text },
        differentiator: candidate.differentiator ?? candidate.facts[0].text,
        reason: '原厂链接、型号和刚体交互已核对，双角色复审通过',
        verified_urls: evidence.map(entry => entry.url),
        review_binding: last.key ?? null,
        source_receipts: last.evidence,
      } : null,
      specDecision: {
        subject: 'spec', id, decision: 'approved',
        reason: '双角色复审通过，按当前版本及 SHA-256 批准',
        checks, review_binding: last.key ?? null,
        evidence: evidence.map(entry => entry.url),
        source_receipts: last.evidence,
      },
    });
  } catch (error) {
    blocked.push({ id, reason: error.message });
  }
}
if (!prepared.length) die(`全部 ${approval.length} 款均未通过前置校验：${blocked.map(row => row.id + '：' + row.reason).join('；')}`);

const staged = prepared.filter(row => row.isNew).map(row => ({
  id: row.id,
  title: row.candidate.title,
  category: row.candidate.category,
  traits: row.candidate.traits ?? defaultTraits,
  identity: row.candidate.identity ?? `${row.candidate.title} / ${row.candidate.model}`,
  differentiator: row.candidate.differentiator ?? row.candidate.facts[0].text,
  features: row.candidate.features ?? { structure: row.candidate.facts[0].text, interaction: row.candidate.facts[1].text },
  evidence: row.evidence.map((entry, index) => ({ ...entry, model: row.candidate.model ?? `source-${index + 1}` })),
}));

const writeJson = (name, data) => {
  const path = join(work, name);
  writeFileSync(path, json(data));
  return path;
};

const cli = (command, ...args) => {
  const output = execFileSync(process.execPath, [join(root, 'tools', 'catalog.mjs'), command, '--db', target, ...args], { encoding: 'utf8' });
  return output.trim() ? JSON.parse(output) : {};
};

if (staged.length) {
  cli('stage-candidates', '--batch', o.batch, '--input', writeJson('candidates.json', staged));
}

if (prepared.some(row => row.assetDecision)) {
  cli('review-import', '--reviewer', actor, '--input', writeJson('decisions-asset.json', prepared.filter(row => row.assetDecision).map(row => row.assetDecision)));
}

for (const row of prepared) {
  const draftPath = join(work, `draft-${row.id}.md`);
  writeFileSync(draftPath, row.markdown);
  cli('add-spec', '--id', row.id, '--input', draftPath);
}

{
  const decisions = [];
  const reader = new DatabaseSync(target, { readOnly: true });
  try {
    for (const row of prepared) {
      const spec = reader.prepare('SELECT version,sha256 FROM spec_versions WHERE asset_id=? ORDER BY version DESC LIMIT 1').get(row.id);
      if (!spec || spec.sha256 !== row.item.spec_sha256) throw new Error(`${row.id} 写库后版本或哈希不符`);
      decisions.push({ ...row.specDecision, version: spec.version, sha256: spec.sha256 });
    }
  } finally { reader.close(); }
  cli('review-import', '--reviewer', actor, '--input', writeJson('decisions-spec.json', decisions));
}

const checkCopy = join(work, 'validate.sqlite');
{
  const reader = new DatabaseSync(target, { readOnly: true });
  try { await backup(reader, checkCopy); } finally { reader.close(); }
}
const validateOut = join(work, 'validation');
const strict = cli2(checkCopy, 'validate', '--strict', '--out', validateOut, '--reviews', join(root, 'data', 'reviews'));
const preview = cli2(checkCopy, 'publish', '--dry-run', '--report', join(work, 'publish-preview.json'));

function cli2(dbPath, command, ...args) {
  const output = execFileSync(process.execPath, [join(root, 'tools', 'catalog.mjs'), command, '--db', dbPath, ...args], { encoding: 'utf8' });
  return output.trim() ? JSON.parse(output) : {};
}

const receipt = {
  mode: o.apply ? 'production' : 'isolated',
  batch: o.batch,
  actor,
  created: new Date().toISOString(),
  source_before: currentHash,
  source_after: o.apply ? hash(readFileSync(sourceDb)) : currentHash,
  list: prepared.map(row => ({ id: row.id, sha256: row.item.spec_sha256, staged: row.isNew })),
  blocked,
  strict,
  preview,
};
const receiptPath = join(work, 'receipt.json');
writeFileSync(receiptPath, json(receipt));

if (o.apply) {
  const receiptRelative = relative(batchDir, receiptPath).replace(/\\/g, '/');
  const updated = ledgerRows.map(row => {
    const hit = prepared.find(entry => entry.id === row.asset_id);
    if (!hit) return row;
    return {
      ...row,
      phase: 'committed',
      spec_sha256: hit.item.spec_sha256,
      attempts: (row.attempts ?? 0) + 1,
      updated_at: new Date().toISOString(),
      blocked_reason: null,
      next_action: null,
      receipts: { ...row.receipts, commit: `${receiptRelative}#${row.asset_id}` },
    };
  });
  const temporary = ledgerPath + '.tmp';
  writeFileSync(temporary, updated.map(row => JSON.stringify(row)).join('\n') + '\n');
  renameSync(temporary, ledgerPath);
}

const after = (() => {
  const db = new DatabaseSync(target, { readOnly: true });
  try { return findings(db).counts; } finally { db.close(); }
})();

console.log(JSON.stringify({
  mode: receipt.mode,
  batch: receipt.batch,
  committed: prepared.length,
  blocked: blocked.length,
  accepted_before: acceptedBefore,
  accepted_after: after.accepted,
  receipt: receiptPath,
}, null, 2));

function findingsOf(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return findings(db).counts.accepted; } finally { db.close(); }
}
