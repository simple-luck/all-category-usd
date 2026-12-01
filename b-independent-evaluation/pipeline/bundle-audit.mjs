import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {digest, loadPolicyManifest} from '../../tools/shared/audit-contract.mjs';
import {evaluateP2, frozenInput, prepareP2Ledger} from '../../tools/shared/audit-p2.mjs';
import {runAudit} from '../../tools/shared/audit-runner.mjs';
import {check, get, hash, open, run, transaction} from '../../tools/shared/legacy.mjs';

import {loadSpecReference, withSpecReference} from './spec-reference.mjs';

const providerId = 'mock';
const modelId = 'offline-abstention-v1';
const promptVersion = 'bundle-development-v1';
const modes = {single: ['reviewer'], dual: ['reviewer', 'skeptic', 'challenge']};

function offlineReview({input}) {
  const decision = input.card.task_type === 'ASSET_DEDUP_VARIANT' ? 'uncertain' : 'pending';
  const structured = {
    decision, rationale: '离线流程检查，语义判断留给独立审核员。', policy_rule: 'unresolved',
    risk: 'unknown', facts: [], counterexamples: [], unresolved_questions: ['待独立核实来源与判断。']
  };
  return {raw: JSON.stringify(structured), structured};
}

function createLedgers(directory, cases, policyVersion) {
  mkdirSync(directory, {mode: 0o700});
  const source = open(':memory:');
  try {
    source.exec(readFileSync(new URL('../../data/migrations/audit_ledger.sql', import.meta.url), 'utf8'));
    transaction(source, () => {
      for (const {card} of cases) {
        check(['definition', 'calibration'].includes(card.split), '仅接收开发案例');
        run(source, 'INSERT INTO audit_cases VALUES(?,?,?,?,?,?)', card.case_id, card.task_type,
          card.split, card.db_snapshot_hash, policyVersion, JSON.stringify(card));
      }
    });
    for (const lane of ['review', 'reference']) {
      prepareP2Ledger(source, join(directory, lane + '.sqlite'), 'development', lane);
    }
  } finally { source.close(); }
}

function checkRecordBindings(bundle, item, binding) {
  const ids = item.record_ids;
  check(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length &&
    ids.every(id => bundle.records.has(id)), '案例引用无效生产记录 ' + binding.case_id);
  const records = ids.map(id => bundle.records.get(id));
  const specs = records.filter(record => record.spec_version !== null);
  check(binding.snapshot_hash === bundle.manifest.source_snapshot_sha256 && specs.length <= 1 &&
    binding.spec_sha256 === (specs[0]?.spec_sha256 ?? null), '案例未绑定包内的快照或正文 ' + binding.case_id);
  if (binding.task_type === 'ASSET_DEDUP_VARIANT') {
    check(ids.filter(id => id.startsWith('asset:')).length >= 2, '去重案例需要成对的款式 ID');
  }
  return records;
}

function coverageByTask(scores, cases, tasks) {
  return Object.fromEntries(tasks.map(task => {
    const denominator = cases.filter(c => c.task_type === task).length;
    const numerator = scores.by_task_type[task]?.reviewed ?? 0;
    return [task, {numerator, denominator, rate: denominator ? numerator / denominator : null}];
  }));
}

export async function auditCases({bundle, cases, workDir, evaluationRunId, evalGitCommit, evalCodeHash, specReference=loadSpecReference()}) {
  const config = loadPolicyManifest();
  const policy = config.manifest;
  const evaluatorFiles = ['bundle-audit.mjs', '../../tools/shared/audit-contract.mjs', '../../tools/shared/audit-p2.mjs',
    '../../tools/shared/audit-runner.mjs', '../../tools/shared/audit-evidence.mjs', '../../tools/shared/audit-evaluation.mjs',
    '../../tools/shared/audit-gold.mjs'];
  const evaluatorHash = digest(evaluatorFiles.map(file => [file, hash(readFileSync(new URL(file, import.meta.url)))]));
  const provenance = {
    production_run_id: bundle.manifest.production_run_id, bundle_sha256: bundle.bundleHash,
    origin: bundle.manifest.origin, evaluation_run_id: evaluationRunId, eval_git_commit: evalGitCommit ?? null,
    eval_code_sha256: evalCodeHash ?? evaluatorHash, evaluator_sha256: evaluatorHash,
    production_policy_version: bundle.manifest.policy_version,
    production_policy_hash: bundle.manifest.policy_hash, policy_version: policy.policy_version,
    policy_hash: policy.policy_hash, provider_id: providerId, model_id: modelId, parameters: {},
    prompt_version: promptVersion, prompt_sha256: hash(offlineReview.toString())
  };
  const privateDir = join(workDir, 'private');
  createLedgers(privateDir, cases, policy.policy_version);
  const writePrivate = (file, data) => writeFileSync(join(privateDir, file),
    JSON.stringify(data) + '\n', {flag: 'wx', mode: 0o600});
  const db = open(join(privateDir, 'review.sqlite'));
  const scoreInputs = [], feedback = [], strategies = {}, errorsByCode = {};
  const byTask = Object.fromEntries(policy.task_types.map(task => [task, {sampled: 0, feedback: 0}]));
  const predictions = Object.fromEntries(Object.entries(modes).map(([mode, roles]) => [
    mode, {aggregate: [], byRole: Object.fromEntries(roles.map(role => [role, []]))}
  ]));
  try {
    for (const item of cases) {
      const input = withSpecReference(frozenInput(db, item.card.case_id, item.evidence, {config}),specReference);
      const {case_id, task_type} = input.binding;
      const records = checkRecordBindings(bundle, item, input.binding);
      byTask[task_type].sampled++;
      scoreInputs.push({case_id, task_type, card: input.card, evidence: input.evidence, binding: input.binding,
        label: null, valid_targets: item.valid_targets, verified_q_relations: item.verified_q_relations,
        spec_errors: item.spec_errors});
      for (const mode of Object.keys(modes)) {
        const {result, opinions} = await runAudit(db, {
          input, mode, runId: evaluationRunId + '/' + mode, models: {reviewer: modelId},
          promptVersion, provider: offlineReview, providerId
        });
        predictions[mode].aggregate.push(result);
        for (const opinion of opinions) predictions[mode].byRole[opinion.role].push(opinion);
      }
      for (const [code, diagnostics] of Map.groupBy(item.diagnostics, diagnostic => diagnostic.code)) {
        errorsByCode[code] = (errorsByCode[code] ?? 0) + 1;
        byTask[task_type].feedback++;
        const identity = [bundle.bundleHash, evaluationRunId, input.binding, item.record_ids, code];
        feedback.push({
          ...provenance, feedback_id: 'fb-' + digest(identity), case_id, task_type,
          record_ids: item.record_ids, binding: input.binding,
          ...(item.spec_refs ? {dedup_tag_key:item.dedup_tag_key,spec_refs:item.spec_refs} : {}),
          evidence_refs: [...new Set(records.flatMap(record => record.evidence_refs))],
          source: 'structural_check', error_code: code, detail: diagnostics.map(d => d.detail).join('；'),
          impact: 'proposal', status: 'needs_review',
          reproduce: {case_id, record_ids: item.record_ids, check: code, bundle_sha256: bundle.bundleHash}
        });
      }
    }
    writePrivate('bundles.json', scoreInputs.map(({case_id, evidence, valid_targets, verified_q_relations, spec_errors}) =>
      ({case_id, evidence, valid_targets, verified_q_relations, spec_errors})));
    for (const [mode, results] of Object.entries(predictions)) {
      writePrivate('predictions-' + mode + '.json', results.aggregate);
      const byRole = {};
      for (const [role, opinions] of Object.entries(results.byRole)) {
        const scores = evaluateP2(scoreInputs, opinions);
        byRole[role] = {scores, prediction_sha256: digest(opinions),
          coverage_by_task: coverageByTask(scores, scoreInputs, policy.task_types)};
      }
      strategies[mode] = {aggregate: evaluateP2(scoreInputs, results.aggregate),
        prediction_sha256: digest(results.aggregate), by_role: byRole};
    }
    const calls = get(db, 'SELECT count(*) AS n FROM p2_calls').n;
    const report = {
      ...provenance, spec_reference:{sha256:specReference.sha256,source:specReference.guide.source,
        example_count:specReference.guide.examples.length}, partition: 'development', case_count: cases.length, human_gold_count: 0,
      calls, feedback_count: feedback.length, errors_by_code: errorsByCode, by_task: byTask, strategies
    };
    return {report, feedback, predictions:{single:predictions.single.aggregate,dual:predictions.dual.aggregate}};
  } finally { db.close(); }
}
