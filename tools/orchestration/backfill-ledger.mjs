import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { findings } from '../shared/policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({ options: {
  batch: { type: 'string' },
  reconcile: { type: 'string' },
  'dry-run': { type: 'boolean' },
}});

if (!values.batch) {
  throw new Error('用法：node tools/orchestration/backfill-ledger.mjs --batch <batch-id> [--reconcile <对账.json>] [--dry-run]');
}

const batchDir = join(root, 'data', 'batches', values.batch);
const taskPath = join(batchDir, 'task.json');
if (!existsSync(taskPath)) throw new Error(`批次 ${values.batch} 缺少 task.json；请先写入军令状`);

const task = JSON.parse(readFileSync(taskPath, 'utf8').replace(/^\uFEFF/, ''));
const ledgerPath = join(batchDir, 'ledger.ndjson');
const reconcilePath = values.reconcile ?? join(batchDir, 'receipts', '30份正式入库对账.json');
if (!existsSync(reconcilePath)) throw new Error(`找不到对账文件：${reconcilePath}`);

const reconcile = JSON.parse(readFileSync(reconcilePath, 'utf8').replace(/^\uFEFF/, ''));
const sourceDb = resolve(root, task.completion.source_db);
if (!existsSync(sourceDb)) throw new Error(`正式库不存在：${sourceDb}`);

const db = new DatabaseSync(sourceDb, { readOnly: true });
const result = findings(db);
const acceptedById = new Map(result.publishable.map(entry => [entry.asset.id, entry]));

const receiptById = new Map();
for (const name of ['vertex-final-production', 'batch2-production', 'batch3-production', 'batch4-production']) {
  const file = join(batchDir, 'receipts', name, 'receipt.json');
  if (!existsSync(file)) continue;
  const receipt = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  for (const item of receipt.list ?? []) {
    const id = item.asset_id ?? item.id;
    if (id) receiptById.set(id, `receipts/${name}/receipt.json#${id}`);
  }
}

const qByCategory = new Map();
for (const row of db.prepare("SELECT category_id,qcode FROM q_mappings WHERE origin='delivery'").all()) {
  if (!qByCategory.has(row.category_id)) qByCategory.set(row.category_id, row.qcode);
}
const registered = new Set(db.prepare('SELECT id FROM assets').all().map(row => row.id));
const dbTagById = new Map(db.prepare('SELECT id,batch FROM assets').all().map(row => [row.id, row.batch]));
db.close();

const now = new Date().toISOString();
const evidenceFailure = text => /403|fetch failed|timeout|超时|ECONN|ENOTFOUND/i.test(String(text ?? ''));

const rows = reconcile.list.map(item => {
  const entry = acceptedById.get(item.id);
  const isRegistered = registered.has(item.id);
  const gaps = (item.gaps?.length ? item.gaps : item.gap ? [item.gap] : []).filter(Boolean);
  let phase, specSha = null, nextAction = null, attempts = 0, updatedAt = now;

  if (entry) {
    phase = 'committed';
    specSha = entry.spec?.sha256 ?? null;
    attempts = 1;
    updatedAt = entry.review?.reviewed_at ?? now;
  } else {
    phase = 'evidence_gap';
    const steps = [];
    if (!isRegistered) steps.push('先登记候选');
    if (evidenceFailure([...(item.errors ?? []), item.gap].join(' '))) steps.push('换来源重取证');
    if (gaps.length) steps.push('close-gaps：' + gaps.join('；'));
    if (!steps.length) steps.push('close-gaps：补齐建模证据');
    nextAction = steps.join(' → ');
  }

  return {
    schema_version: 1,
    asset_id: item.id,
    category: item.category ?? null,
    qcode: qByCategory.get(item.category) ?? null,
    phase,
    gaps,
    spec_sha256: specSha,
    attempts,
    updated_at: updatedAt,
    blocked_reason: null,
    next_action: nextAction,
    candidate: { url: item.url ?? null, locator: item.locator ?? null },
    receipts: entry && receiptById.has(item.id) ? { commit: receiptById.get(item.id) } : {},
    db_batch_tag: dbTagById.get(item.id) ?? null,
  };
});

const counts = rows.reduce((acc, row) => {
  acc[row.phase] = (acc[row.phase] ?? 0) + 1;
  return acc;
}, {});

console.log(`批次 ${values.batch}：花名册 ${rows.length} 行`);
console.log(`phase 分布：${JSON.stringify(counts)}`);
console.log(`正式库现算 accepted：${result.counts.accepted}`);
console.log(`花名册内 committed：${counts.committed ?? 0}`);

if (counts.committed !== result.counts.accepted) {
  throw new Error(`口径不一致：花名册 committed=${counts.committed ?? 0}，正式库 accepted=${result.counts.accepted}；不得写入账本`);
}
if (rows.length !== new Set(rows.map(row => row.asset_id)).size) {
  throw new Error('花名册存在重复 asset_id');
}

if (values['dry-run']) {
  console.log('dry-run：未写入');
} else {
  const body = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  const temporary = ledgerPath + '.tmp';
  writeFileSync(temporary, body);
  renameSync(temporary, ledgerPath);
  console.log(`已写入 ${ledgerPath}`);
}
