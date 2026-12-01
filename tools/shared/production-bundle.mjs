import {chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync} from 'node:fs';
import {dirname, join, relative, resolve, sep} from 'node:path';
import {check, hash, write} from './legacy.mjs';

const manifestName = 'manifest.json';
const sha = /^[0-9a-f]{64}$/;
const jsonl = text => text.trimEnd().split('\n').filter(Boolean).map(line => JSON.parse(line));
export const lines = values => values.map(value => JSON.stringify(value)).join('\n')+'\n';
const safePath = path => typeof path === 'string' &&
  path.split('/').every(part => /^[a-z0-9][a-z0-9_.-]*$/i.test(part) && !part.endsWith('.'));
const describe = (path, bytes) => ({path, bytes: Buffer.byteLength(bytes), sha256: hash(bytes)});

function unique(rows, key) {
  const byId = new Map(rows.map(row => [row[key], row]));
  check(byId.size === rows.length && rows.every(row => typeof row[key] === 'string' && row[key]), 'ID 缺失或重复 '+key);
  return byId;
}

export function readBundle(root, {forEvaluation = false} = {}) {
  const read = path => {
    check(safePath(path) && path.split('/').every((_, i, parts) =>
      !lstatSync(join(root, ...parts.slice(0,i+1))).isSymbolicLink()), '包内路径无效 '+path);
    check(lstatSync(join(root,path)).isFile(), '包内需要常规文件 '+path);
    return readFileSync(join(root,path));
  };
  check(!lstatSync(root).isSymbolicLink(), '包路径不能是符号链接');
  const manifestBytes = read(manifestName);
  const utf8 = new TextDecoder('utf-8',{fatal:true});
  const manifest = JSON.parse(utf8.decode(manifestBytes));
  const origins = forEvaluation ? ['synthetic','production','historical'] : ['synthetic'];
  const runId = forEvaluation ? /^[a-z0-9][a-z0-9_-]*$/i : /^[a-z0-9][a-z0-9_-]+$/;
  check(manifest.schema_version === 1 && origins.includes(manifest.origin) &&
    typeof manifest.production_run_id === 'string' && runId.test(manifest.production_run_id) && typeof manifest.working_tree_dirty === 'boolean' &&
    /^[0-9a-f]{40}$/.test(manifest.git_commit) && sha.test(manifest.policy_hash) &&
    sha.test(manifest.source_snapshot_sha256) && Number.isFinite(Date.parse(manifest.created_at)) &&
    manifest.production_gate_version && manifest.production_version && manifest.policy_version &&
    manifest.db_schema_revision?.length && manifest.generation?.method, '生产包 manifest 不完整或版本未知');
  const files = unique(manifest.files, 'path');
  const entries = readdirSync(root,{recursive:true,withFileTypes:true}).filter(entry => !entry.isDirectory());
  check(entries.length === files.size+1 && !files.has(manifestName) && entries.every(entry => {
    const path = relative(root,join(entry.parentPath,entry.name)).split(sep).join('/');
    return entry.isFile() && (path === manifestName || files.has(path));
  }), '包文件清单不符');
  const verified = new Map();
  for (const [path, expected] of files) {
    const content = read(path);
    const actual = describe(path,content);
    check(actual.bytes === expected.bytes && actual.sha256 === expected.sha256, '包文件哈希不符 '+path);
    verified.set(path,content);
  }
  let snapshotPath = 'source/synthetic-snapshot.json';
  if (forEvaluation && Object.hasOwn(manifest,'source_snapshot_path')) {
    snapshotPath = manifest.source_snapshot_path;
  } else if (forEvaluation && !files.has(snapshotPath)) {
    const matches = [...files.values()].filter(f => f.path.startsWith('source/') && f.sha256 === manifest.source_snapshot_sha256);
    check(matches.length === 1, '需要能唯一定位的源快照附件');
    snapshotPath = matches[0].path;
  }
  check(files.get(snapshotPath)?.sha256 === manifest.source_snapshot_sha256, '源快照绑定不符');
  const rows = (path, key) => {
    check(verified.has(path),'包内缺少 '+path);
    return unique(jsonl(utf8.decode(verified.get(path))),key);
  };
  const records = rows('records.jsonl','record_id');
  const evidence = rows('evidence.jsonl','id');
  const reviews = forEvaluation && !verified.has('reviews.jsonl') ? new Map() : rows('reviews.jsonl','id');
  for (const e of evidence.values()) {
    if (!forEvaluation || e.controlled_ref != null) {
      check(files.has(e.controlled_ref) && files.get(e.controlled_ref).sha256 === e.content_sha256, '证据附件绑定不符 '+e.id);
    }
  }
  for (const r of records.values()) {
    const expected = r.spec_version !== null ? 'spec:'+r.asset_id+'@'+r.spec_version :
      r.asset_id !== null ? 'asset:'+r.asset_id : 'category:'+r.category_id;
    check(r.origin === manifest.origin && r.record_id === expected && r.status &&
      Object.hasOwn(r,'human_confirmation') && Array.isArray(r.evidence_refs) && Array.isArray(r.review_refs) &&
      r.evidence_refs.every(id => evidence.has(id)) && r.review_refs.every(id => reviews.has(id)), '记录绑定不完整 '+r.record_id);
    if (r.spec_version !== null) {
      check(Number.isSafeInteger(r.spec_version) && r.spec_version > 0 && sha.test(r.spec_sha256) &&
        files.get(r.markdown_path)?.sha256 === r.spec_sha256 && records.has('asset:'+r.asset_id), '正文绑定不符 '+r.record_id);
      if (r.status === 'accepted') check(r.review_refs.some(id => {
        const review = reviews.get(id);
        return review.subject === 'spec' && review.subject_id === r.asset_id && review.decision === 'approved' &&
          review.spec_version === r.spec_version && review.spec_sha256 === r.spec_sha256;
      }), '验收记录缺少当前正文审批 '+r.record_id);
    } else check(r.spec_sha256 === null, '无正文记录的哈希必须为空 '+r.record_id);
    check(records.has('category:'+r.category_id), '找不到分类 '+r.category_id);
    if (r.canonical_id) check(records.has('asset:'+r.canonical_id), '找不到主款 '+r.canonical_id);
  }
  if (forEvaluation) return {manifest, records, evidence, reviews, files:verified, sourceSnapshotPath:snapshotPath, bundleHash:hash(manifestBytes)};
  return {manifest, records};
}

export function sealBundle(target, metadata, payload) {
  target = resolve(target);
  const manifest = {...metadata, files: Object.entries(payload).map(([path,data]) => describe(path,data))};
  if (existsSync(target)) {
    const existing = readBundle(target).manifest;
    check(JSON.stringify(existing) === JSON.stringify(manifest), '同一 run 已封存不同内容');
    return existing;
  }
  const staging = mkdtempSync(join(dirname(target),'.bundle-'));
  try {
    for (const [path, content] of Object.entries(payload)) {
      check(safePath(path) && path !== manifestName, '包内路径无效 '+path);
      write(join(staging,path),content);
    }
    write(join(staging,manifestName),JSON.stringify(manifest,null,2)+'\n');
    readBundle(staging);
    for (const path of [manifestName,...Object.keys(payload)]) chmodSync(join(staging,path),0o444);
    renameSync(staging,target);
  } catch (error) {
    for (const path of [manifestName,...Object.keys(payload)]) {
      if (safePath(path) && existsSync(join(staging,path))) chmodSync(join(staging,path),0o644);
    }
    rmSync(staging,{recursive:true,force:true});
    throw error;
  }
  return manifest;
}

export function locateFeedback(root, entry) {
  const {manifest, records, bundleHash} = readBundle(root, {forEvaluation:true});
  check(entry.feedback_id && entry.production_run_id === manifest.production_run_id &&
    Array.isArray(entry.record_ids) && entry.record_ids.length > 0 &&
    new Set(entry.record_ids).size === entry.record_ids.length, '反馈 run 或记录 ID 不符');
  check(entry.record_ids.every(id => records.has(id)), '反馈引用未知记录');
  if (Object.hasOwn(entry,'bundle_sha256')) check(entry.bundle_sha256 === bundleHash, '反馈生产包摘要不符');
  if (Object.hasOwn(entry.binding ?? {},'snapshot_hash')) {
    check(entry.binding.snapshot_hash === manifest.source_snapshot_sha256, '反馈源快照绑定不符');
  }
  const matches = entry.record_ids.map(id => records.get(id));
  const specs = matches.filter(r => r.spec_version !== null);
  check(specs.length <= 1 && Object.hasOwn(entry.binding ?? {},'spec_sha256') &&
    entry.binding.spec_sha256 === (specs[0]?.spec_sha256 ?? null), '反馈正文绑定不符');
  return {feedback_id: entry.feedback_id, production_run_id: entry.production_run_id, records: matches};
}
