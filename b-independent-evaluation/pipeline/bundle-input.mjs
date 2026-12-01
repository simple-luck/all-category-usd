import {isDeepStrictEqual} from 'node:util';
import {check, hash} from '../../tools/shared/legacy.mjs';
import {sha} from '../../tools/shared/audit-contract.mjs';
import {readBundle} from '../../tools/shared/production-bundle.mjs';

const text = value => typeof value === 'string' && value.trim().length > 0;
const timestamp = value => text(value) && Number.isFinite(Date.parse(value));
const unique = values => new Set(values).size === values.length;

function rejectHoldout(value) {
  if (!value || typeof value !== 'object') return;
  check(value.holdout !== true && value.is_holdout !== true &&
    ![value.split, value.partition, value.dataset_split].some(label =>
      typeof label === 'string' && label.toLowerCase() === 'holdout'), '开发评估不能导入保留集 holdout');
  for (const child of Object.values(value)) rejectHoldout(child);
}

function validateProvenance(manifest, provenance) {
  // The C492 exporter freezes its metadata before it adds created_at and the file list.
  if (provenance.metadata) {
    for (const field of ['schema_version', 'db_schema_revision', 'production_run_id', 'production_version',
      'git_commit', 'working_tree_dirty', 'source_snapshot_sha256', 'policy_version', 'policy_hash',
      'production_gate_version', 'origin', 'generation', 'created_at']) {
      if (Object.hasOwn(provenance.metadata,field)) {
        check(isDeepStrictEqual(provenance.metadata[field],manifest[field]), '生产来源与清单不一致 '+field);
      }
    }
  }
  if (Array.isArray(provenance.policy)) {
    check(provenance.policy.length > 0 && provenance.policy.every(entry => text(entry.path) && sha(entry.sha256)) &&
      hash(JSON.stringify(provenance.policy,null,2)+'\n') === manifest.policy_hash, '生产政策清单摘要不符');
  }
}

export function readEvaluationBundle(path) {
  const bundle = readBundle(path,{forEvaluation:true});
  const {manifest, records, evidence, reviews, files} = bundle;
  check(text(manifest.policy_version) && text(manifest.production_gate_version) && text(manifest.production_version) &&
    timestamp(manifest.created_at) && text(manifest.generation.method), '生产版本或来源说明无效');
  check(Array.isArray(manifest.db_schema_revision) &&
    manifest.db_schema_revision.every(revision => text(revision.id) && sha(revision.sha256)) &&
    unique(manifest.db_schema_revision.map(revision => revision.id)), '生产 Schema 迁移 ID 或摘要无效');
  check(records.size > 0,'生产包没有可评估记录');
  rejectHoldout(manifest);
  const decoder = new TextDecoder('utf-8',{fatal:true});
  for (const [name, bytes] of files) {
    check(!/(?:^|[/_.-])holdout(?:$|[/_.-])/i.test(name),'开发评估不能导入保留集文件 '+name);
    if (name.endsWith('.json')) {
      const data = JSON.parse(decoder.decode(bytes));
      rejectHoldout(data);
      if (name === bundle.sourceSnapshotPath && data?.origin != null) {
        check(data.origin === manifest.origin,'快照来源类型与清单不符');
      }
      if (name === 'provenance.json') validateProvenance(manifest,data);
    } else if (name.endsWith('.jsonl')) {
      for (const line of decoder.decode(bytes).split(/\r?\n/)) if (line.trim()) rejectHoldout(JSON.parse(line));
    }
  }
  for (const e of evidence.values()) {
    check(text(e.source_type) && text(e.locator) && timestamp(e.retrieved_at) && sha(e.content_sha256) &&
      (text(e.controlled_ref) || (text(e.source_uri) && URL.canParse(e.source_uri))), '证据来源、定位或摘要缺失 '+e.id);
    if (e.source_type === 'synthetic') check(manifest.origin === 'synthetic', '合成证据混入真实包 '+e.id);
    if (e.origin != null) check(e.origin === manifest.origin, '证据来源类型与清单不符 '+e.id);
  }
  for (const review of reviews.values()) {
    check(text(review.subject) && text(review.subject_id) && text(review.reviewer) && text(review.reason) &&
      text(review.decision) && timestamp(review.reviewed_at) && text(review.rule_version), '审核回执不完整 '+review.id);
    if (review.origin != null) check(review.origin === manifest.origin, '审核来源类型与清单不符 '+review.id);
  }
  for (const record of records.values()) {
    check(text(record.category_id) && (record.asset_id === null || text(record.asset_id)) && text(record.status) &&
      unique(record.evidence_refs) && unique(record.review_refs), '对象身份或引用无效 '+record.record_id);
    if (record.spec_version !== null) {
      const asset = records.get('asset:'+record.asset_id);
      check(text(record.asset_id) && asset?.category_id === record.category_id, 'Spec 与款式的品类绑定不符 '+record.record_id);
      decoder.decode(files.get(record.markdown_path));
    }
  }
  return bundle;
}
