import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { findings } from '../shared/policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const die = message => { throw new Error(message); };

const { values: o } = parseArgs({ options: {
  batch: { type: 'string' },
  exec: { type: 'boolean' },
  json: { type: 'boolean' },
  max: { type: 'string' },
  'dry-run': { type: 'boolean' },
}});
if (!o.batch) die('用法：node tools/orchestration/run-batch.mjs --batch <id> [--exec] [--json] [--max <n>] [--dry-run]');

const batchId = o.batch;
const batchDir = join(root, 'data', 'batches', batchId);
const indexPath = join(root, 'data', 'batches', 'index.json');
const taskPath = join(batchDir, 'task.json');
const ledgerPath = join(batchDir, 'ledger.ndjson');
for (const path of [taskPath, ledgerPath]) if (!existsSync(path)) die(`批次 ${batchId} 缺少 ${relative(root, path)}`);

const task = read(taskPath);
const ledger = readFileSync(ledgerPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
if (!ledger.length) die('账本为空');

const lockPath = join(batchDir, 'batch-lock.sqlite');
const lock = new DatabaseSync(lockPath);
lock.exec('PRAGMA busy_timeout=0');
try {
  lock.exec('BEGIN EXCLUSIVE');
} catch {
  die(`批次 ${batchId} 正在被另一个进程执行（锁：${relative(root, lockPath)}）`);
}

const sourceDb = resolve(root, task.completion.source_db);
if (!existsSync(sourceDb)) die(`正式库不存在：${sourceDb}`);

const db = new DatabaseSync(sourceDb, { readOnly: true });
const result = findings(db);
const acceptedById = new Map(result.publishable.map(entry => [entry.asset.id, entry]));
const assetRows = new Map(db.prepare('SELECT id,status,primary_category_id FROM assets').all().map(row => [row.id, row]));
const specById = new Map(db.prepare(`SELECT s.asset_id,s.version,s.sha256 FROM spec_versions s JOIN
  (SELECT asset_id,max(version) AS version FROM spec_versions GROUP BY asset_id) v USING (asset_id,version)`).all().map(row => [row.asset_id, row]));
const approvedSpec = new Set(db.prepare("SELECT subject_id FROM reviews WHERE subject='spec' AND decision='approved'").all().map(row => row.subject_id));
const categoryName = new Map(db.prepare('SELECT id,name FROM category_nodes').all().map(row => [row.id, row.name]));
db.close();

const members = new Set(ledger.map(row => row.asset_id));
const acceptedMembers = ledger.filter(row => acceptedById.has(row.asset_id));
const target = Number(task.completion.target ?? 0);
const gap = Math.max(target - acceptedMembers.length, 0);

const drift = [];
const rows = ledger.map(row => {
  const isAccepted = acceptedById.has(row.asset_id);
  if (row.phase === 'committed' && !isAccepted) {
    drift.push({ asset_id: row.asset_id, reason: '账本记为已入库，但正式库当前不再满足 accepted（审批或版本已变）' });
    return { ...row, phase: 'blocked', blocked_reason: 'acceptance_lost', next_action: '复核审批绑定与当前正文版本' };
  }
  if (row.phase !== 'committed' && isAccepted) {
    return { ...row, phase: 'committed', spec_sha256: acceptedById.get(row.asset_id).spec?.sha256 ?? row.spec_sha256, blocked_reason: null, next_action: null };
  }
  return row;
});

const writeLedger = () => {
  const temporary = ledgerPath + '.tmp';
  writeFileSync(temporary, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  renameSync(temporary, ledgerPath);
};

const pending = rows.filter(row => row.phase !== 'committed' && !['replaced', 'rejected'].includes(row.phase));
const byPhase = pending.reduce((acc, row) => {
  acc[row.phase] = (acc[row.phase] ?? 0) + 1;
  return acc;
}, {});

const routes = {
  discovered: { tool: '判断卡（人工/模型）', action: '判断 new / same / excluded' },
  staged: { tool: 'tools/generation/generate-spec.mjs', action: '出稿' },
  drafted: { tool: 'tools/evidence/close-gaps.mjs', action: '核实建模缺口后重出稿' },
  evidence_gap: { tool: 'tools/evidence/close-gaps.mjs', action: '补证' },
  identity_pending: { tool: 'tools/evidence/research-identity.mjs', action: '判同款' },
  in_review: { tool: 'tools/review/spec-review.mjs', action: '等待/重试复审' },
  reviewed: { tool: 'tools/commit/commit-batch.mjs', action: '装配 B-1 决定' },
  ready_for_b1: { tool: 'tools/commit/commit-batch.mjs', action: '写库' },
  blocked: { tool: '—', action: '人工处理' },
};

const plan = pending.map(row => ({
  asset_id: row.asset_id,
  category: row.category,
  category_name: categoryName.get(row.category) ?? null,
  phase: row.phase,
  next_action: row.next_action,
  tool: routes[row.phase]?.tool ?? '—',
  step: routes[row.phase]?.action ?? '—',
  attempts: row.attempts ?? 0,
}));

const coverage = (() => {
  const perCategory = new Map();
  for (const row of rows) {
    if (!row.category) continue;
    if (!perCategory.has(row.category)) perCategory.set(row.category, { accepted: 0, pending: 0, blocked: 0 });
    const slot = perCategory.get(row.category);
    if (row.phase === 'committed') slot.accepted += 1;
    else if (row.phase === 'blocked' || row.phase === 'rejected') slot.blocked += 1;
    else slot.pending += 1;
  }
  const floor = Number(task.coverage?.min_per_category ?? 1);
  const unmet = [...perCategory.entries()]
    .filter(([, slot]) => slot.accepted < floor && slot.pending === 0)
    .map(([category, slot]) => ({ category, name: categoryName.get(category) ?? null, accepted: slot.accepted, blocked: slot.blocked }));
  return { total_categories: perCategory.size, unmet };
})();

const stopReasons = [];
if (gap === 0) stopReasons.push('target_reached');
if (coverage.unmet.length) stopReasons.push('candidate_pool_exhausted');
if (drift.length) stopReasons.push('ledger_drift');

const executed = [];
if (o.exec && !o['dry-run']) {
  const limit = Number(o.max ?? 1);
  const runnable = rows.filter(row => row.phase === 'ready_for_b1').slice(0, limit);
  for (const row of runnable) {
    const reviewsPath = join(batchDir, 'runs', 'latest-review-results.json');
    if (!existsSync(reviewsPath)) {
      executed.push({ asset_id: row.asset_id, status: 'skipped', reason: `缺少复审结果 ${relative(root, reviewsPath)}` });
      continue;
    }
    const draftsDir = join(batchDir, 'runs', 'drafts');
    if (!existsSync(draftsDir)) {
      executed.push({ asset_id: row.asset_id, status: 'skipped', reason: '缺少草稿目录 data/batches/<id>/runs/drafts' });
      continue;
    }
    try {
      const output = execFileSync(process.execPath,
        [join(root, 'tools', 'commit', 'commit-batch.mjs'), '--batch', batchId, '--reviews', reviewsPath, '--drafts', draftsDir],
        { encoding: 'utf8' });
      executed.push({ asset_id: row.asset_id, status: 'preflight_ok', receipt: JSON.parse(output).receipt });
    } catch (error) {
      executed.push({ asset_id: row.asset_id, status: 'failed', reason: String(error.message).split('\n')[0].slice(0, 300) });
    }
  }
}

if (!o['dry-run'] && (drift.length || rows.some((row, index) => row.phase !== ledger[index].phase))) writeLedger();

const report = {
  batch: batchId,
  mode: task.mode,
  target,
  accepted: acceptedMembers.length,
  gap,
  membership: members.size,
  by_phase: byPhase,
  plan,
  coverage,
  drift,
  stop_reasons: stopReasons,
  status: gap === 0 ? 'complete' : stopReasons.length ? 'blocked_or_stalled' : 'in_progress',
  executed,
};

if (o.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`批次 ${batchId}（${task.mode}）`);
  console.log(`[对账] accepted ${acceptedMembers.length}/${target}，缺口 ${gap}；花名册 ${members.size} 款`);
  console.log(`[分布] ${Object.entries(byPhase).map(([key, value]) => `${key} ${value}`).join(' · ') || '无待办'}`);
  if (drift.length) {
    console.log(`[漂移] ${drift.length} 款账本与库不一致：`);
    for (const item of drift) console.log(`  - ${item.asset_id}：${item.reason}`);
  }
  if (plan.length) {
    console.log('[下一步]');
    for (const item of plan) {
      console.log(`  - ${item.asset_id} [${item.category} ${item.category_name ?? ''}] ${item.phase} → ${item.step}`);
      if (item.next_action) console.log(`      账本：${item.next_action}`);
    }
  }
  if (coverage.unmet.length) {
    console.log('[补位] 以下品类已无在办候选，需同品类补入：');
    for (const item of coverage.unmet) console.log(`  - ${item.category} ${item.name ?? ''}（已入库 ${item.accepted}，卡住 ${item.blocked}）`);
  }
  if (executed.length) {
    console.log('[执行]');
    for (const item of executed) console.log(`  - ${item.asset_id}：${item.status}${item.reason ? '（' + item.reason + '）' : ''}`);
  }
  console.log(`[收敛] ${report.status}${stopReasons.length ? '，触发：' + stopReasons.join(', ') : ''}`);
}

lock.exec('ROLLBACK');
lock.close();

if (o.exec && report.stop_reasons.includes('target_reached')) process.exit(0);
