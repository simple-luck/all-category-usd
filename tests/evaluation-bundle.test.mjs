import test from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,cpSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDemoBundle} from '../b-independent-evaluation/pipeline/demo-bundle.mjs';
import {evaluateBundle} from '../b-independent-evaluation/pipeline/run-evaluation.mjs';
import {readEvaluationBundle} from '../b-independent-evaluation/pipeline/bundle-input.mjs';
import {locateFeedback} from '../tools/shared/production-bundle.mjs';
import {hash,open} from '../tools/shared/legacy.mjs';

const read = path => JSON.parse(readFileSync(path,'utf8'));
const lines = path => readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'b-evaluation-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {root, original:createDemoBundle(join(root,'source'),1),out:join(root,'results')};
}
function replace(path, bytes) {
  chmodSync(path,0o600);
  writeFileSync(path,bytes);
}
function changeFile(dir, name, content) {
  replace(join(dir,name),content);
  const path = join(dir,'manifest.json');
  const manifest = read(path);
  Object.assign(manifest.files.find(f => f.path===name),{bytes:Buffer.byteLength(content),sha256:hash(content)});
  replace(path,JSON.stringify(manifest));
}

test('冻结包覆盖五类任务，反馈回到 A 的原记录；修订后重评，重放不重复计数', async t => {
  const {root,original,out} = fixture(t);
  const first = await evaluateBundle(original,out);
  const report = read(join(first.directory,'report.json'));
  const html=readFileSync(first.human_report,'utf8');
  assert.ok(html.includes('Q 编号不一致') && html.includes('暂无可计分样本'));
  const blindHTML=readFileSync(first.blind_review,'utf8');
  assert.ok(blindHTML.includes('labeler_1.jsonl') && blindHTML.includes('Q501862'));
  assert.ok(!blindHTML.includes('possible_missed_duplicate') && !blindHTML.includes('predictions-dual.json'));
  assert.ok(readFileSync(join(out,'human-review.html'),'utf8').includes(first.evaluation_run_id));
  assert.equal(first.human_gold_count,0);
  assert.equal(Object.keys(report.by_task).length,5);
  assert.equal(report.calls,4*first.case_count);
  assert.deepEqual(report.strategies.dual.aggregate.decision_agreement,{numerator:0,denominator:0,rate:null});
  assert.ok(Object.values(report.strategies.dual.by_role.reviewer.coverage_by_task)
    .every(row=>row.numerator===row.denominator && row.numerator>0));
  const feedback = lines(join(first.directory,'feedback.jsonl'));
  assert.deepEqual(feedback.map(f=>f.error_code).sort(),['possible_missed_duplicate','qcode_mismatch']);
  for (const item of feedback) {
    const found = locateFeedback(original,item);
    assert.deepEqual(found.records.map(row=>row.record_id),item.record_ids);
  }
  const cards = lines(join(first.directory,'blind/cards.jsonl'));
  assert.equal(cards.length,first.case_count);
  assert.deepEqual(lines(join(first.directory,'case-map.jsonl')).map(c=>c.case_id),cards.map(c=>c.card.case_id));
  assert.doesNotMatch(JSON.stringify(cards),/"(?:diagnostics|decision|human_confirmation|review_refs|canonical_id|gold|stratum)"\s*:/);
  for (const lane of ['labeler_1','labeler_2','adjudicator']) {
    const forms=lines(join(first.directory,'blind',lane+'.jsonl'));
    assert.equal(forms.length,cards.length);
    assert.ok(forms.every(f=>f.answer.decision===null && f.exposure===null));
  }
  const review=open(join(first.directory,'private/review.sqlite'),{readOnly:true});
  try {
    const requests=review.prepare('select request from p2_calls').all().map(row=>JSON.parse(row.request).input);
    assert.equal(requests.length,report.calls);
    const specRequests=requests.filter(input=>input.card.task_type==='SPEC_QA');
    assert.ok(specRequests.length>0);
    for (const input of specRequests) {
      assert.equal(input.card.spec_reference_sha256,report.spec_reference.sha256);
      assert.deepEqual(input.spec_reference.examples.map(e=>e.asset_name),
        ['microwave','blender','keyboard_87','highlighter','hamburger']);
      assert.ok(input.spec_reference.examples.every(e=>/^---\nasset_name: /m.test(e.markdown) && !/^tag:/m.test(e.markdown)));
      assert.deepEqual(input.spec_reference.examples.at(-1).production_format_notes,['章节缺失或为空 关键约束']);
    }
    assert.ok(requests.filter(input=>input.card.task_type!=='SPEC_QA').every(input=>!input.spec_reference));
  }
  finally { review.close(); }
  assert.equal((await evaluateBundle(original,out)).replayed,true);
  const second = await evaluateBundle(createDemoBundle(join(root,'source'),2),out);
  assert.notEqual(second.evaluation_run_id,first.evaluation_run_id);
  assert.equal(second.feedback_count,0);
  const sample = await evaluateBundle(original,out,{perTask:1,seed:'fixed'});
  assert.equal(sample.case_count,5);
  assert.notEqual(sample.evaluation_run_id,first.evaluation_run_id);
  const concurrent = await Promise.all([1,2].map(() =>
    evaluateBundle(original,join(root,'independent'),{perTask:1,seed:'fixed'})));
  assert.deepEqual(concurrent.map(run=>run.replayed).sort(),[false,true]);
  const [repeated] = concurrent;
  assert.deepEqual(read(join(repeated.directory,'sampling.json')),read(join(sample.directory,'sampling.json')));
  replace(join(first.directory,'feedback.jsonl'),'');
  await assert.rejects(evaluateBundle(original,out),/封存结果/);
});

test('拒绝失配的正文、证据、政策、保留集标记和同名异包，保留拒收记录', async t => {
  const {root,original,out} = fixture(t);
  const bundle=readEvaluationBundle(original);
  const spec=[...bundle.records.values()].find(row=>row.spec_version!==null);
  const duplicate = (name) => {
    const path=join(root,name);
    cpSync(original,path,{recursive:true});
    return path;
  };
  const stale=duplicate('stale');
  changeFile(stale,spec.markdown_path,'Changed spec bytes\n');
  await assert.rejects(evaluateBundle(stale,out),/正文绑定/);
  const evidence=duplicate('evidence');
  changeFile(evidence,'evidence/bench.json','{}\n');
  await assert.rejects(evaluateBundle(evidence,out),/证据附件绑定/);
  const policy=duplicate('policy');
  const m=read(join(policy,'manifest.json'));
  replace(join(policy,'manifest.json'),JSON.stringify({...m,policy_hash:'0'.repeat(64)}));
  await assert.rejects(evaluateBundle(policy,out),/政策|不一致/);
  const holdout=duplicate('holdout');
  const records=lines(join(holdout,'records.jsonl'));
  records[0].split='holdout';
  changeFile(holdout,'records.jsonl',records.map(r=>JSON.stringify(r)+'\n').join(''));
  await assert.rejects(evaluateBundle(holdout,out),/holdout/);
  assert.ok(!existsSync(join(out,'runs')));
  assert.equal(readdirSync(join(out,'rejections')).length,4);
  await evaluateBundle(original,out);
  const changed=duplicate('different-input');
  const manifest=read(join(changed,'manifest.json'));
  replace(join(changed,'manifest.json'),JSON.stringify({...manifest,producer_note:'different bytes'}));
  await assert.rejects(evaluateBundle(changed,out),/冲突/);
  await assert.rejects(evaluateBundle(original,join(original,'new-output')),/隔离/);
  assert.ok(!existsSync(join(original,'new-output')));
});

test('生产与历史来源可走同一开发评估入口，外部证据按未核查处理', async t => {
  const {root,original,out} = fixture(t);
  for (const origin of ['production','historical']) {
    // Exercise the other v1 encodings only; all bytes in this test are authored fixtures.
    const path=join(root,origin);
    cpSync(original,path,{recursive:true});
    const records=lines(join(path,'records.jsonl')).map(r=>({...r,origin}));
    changeFile(path,'records.jsonl',records.map(r=>JSON.stringify(r)+'\n').join(''));
    const evidence=lines(join(path,'evidence.jsonl')).map(row=> {
      const {controlled_ref,...external}=row;
      return external;
    });
    changeFile(path,'evidence.jsonl',evidence.map(r=>JSON.stringify(r)+'\n').join(''));
    const runId='format-check-'+origin;
    const provenance=read(join(path,'provenance.json'));
    Object.assign(provenance.metadata,{origin,production_run_id:runId});
    const snapshotPath='source/synthetic-snapshot.json';
    const snapshot=JSON.stringify({origin,records,evidence})+'\n';
    changeFile(path,snapshotPath,snapshot);
    provenance.metadata.source_snapshot_sha256=hash(snapshot);
    changeFile(path,'provenance.json',JSON.stringify(provenance));
    const manifest=read(join(path,'manifest.json'));
    replace(join(path,'manifest.json'),JSON.stringify({...manifest,origin,production_run_id:runId,
      source_snapshot_path:snapshotPath,source_snapshot_sha256:hash(snapshot)}));
    await assert.rejects(evaluateBundle(path,out),/合成证据/);
    for (const source of evidence) source.source_type='manufacturer_manual';
    changeFile(path,'evidence.jsonl',evidence.map(r=>JSON.stringify(r)+'\n').join(''));
    const result=await evaluateBundle(path,out);
    const feedback=lines(join(result.directory,'feedback.jsonl'));
    assert.equal(feedback[0].origin,origin);
    assert.ok(locateFeedback(path,feedback[0]).records.length);
    const evidenceShown=lines(join(result.directory,'blind/cards.jsonl')).flatMap(c=>c.evidence);
    assert.ok(evidenceShown.length>0 && evidenceShown.every(e=>e.retrieval_status==='unverified'));
    assert.equal(result.human_gold_count,0);
  }
});
