import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {buildCases} from '../b-independent-evaluation/pipeline/bundle-cases.mjs';
import {readEvaluationBundle} from '../b-independent-evaluation/pipeline/bundle-input.mjs';
import {createDemoBundle} from '../b-independent-evaluation/pipeline/demo-bundle.mjs';
import {evaluateBundle} from '../b-independent-evaluation/pipeline/run-evaluation.mjs';
import {hash} from '../tools/shared/legacy.mjs';
import {lines, locateFeedback, sealBundle} from '../tools/shared/production-bundle.mjs';

const red = 'Q12345-RED-OPENABLE-HINGED_LID';
const blue = 'Q12345-hinged_lid-openable-blue';
const specText = readFileSync(new URL('./fixtures/c492/bench_blender.md',import.meta.url),'utf8');

function taggedFixture(t, assets) {
  const root = mkdtempSync(join(tmpdir(),'b-eval-tags-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const {manifest} = readEvaluationBundle(createDemoBundle(root,2));
  const records = [], payload = {};
  const common = {asset_id:null,spec_version:null,spec_sha256:null,human_confirmation:null,
    evidence_refs:[],review_refs:[],status:'approved',origin:'synthetic'};
  for (const {id,category,q='Q12345',verified=true,tags,canonical_id=null,identity=id} of assets) {
    if (!records.some(r=>r.record_id==='category:'+category)) {
      records.push({...common,category_id:category,record_id:'category:'+category,
        q_mappings:[{qcode:q,origin:'delivery',relation:'exact',verification:verified?'verified':'pending'}]});
    }
    const asset = {...common,category_id:category,record_id:'asset:'+id,asset_id:id,canonical_id,identity};
    records.push(asset);
    for (const [index,tag] of tags.entries()) {
      const version=index+1;
      const path='specs/'+id+'-'+version+'.md';
      const qLine='qcode: '+q;
      const text=specText.replace('asset_name: synthetic_c492_bench','asset_name: '+id)
        .replace('qcode: Q501862',tag==null ? qLine : qLine+'\ntag: '+tag);
      payload[path]=text;
      records.push({...common,category_id:category,record_id:'spec:'+id+'@'+version,asset_id:id,status:'draft',
        spec_version:version,spec_sha256:hash(text),markdown_path:path,approved_qcode:verified?q:null});
    }
  }
  payload['records.jsonl']=lines(records);
  payload['evidence.jsonl']='';
  payload['reviews.jsonl']='';
  const snapshot=JSON.stringify({origin:'synthetic',records});
  payload['source/synthetic-snapshot.json']=snapshot;
  const dir=join(root,'tagged-bundle');
  sealBundle(dir,{...manifest,production_run_id:'test-b-tags',source_snapshot_sha256:hash(snapshot)},payload);
  return {dir,root,bundle:readEvaluationBundle(dir)};
}

test('跨目录同一核准 Q：颜色和标签顺序归一，反馈绑定两款的最新 Spec', async t=>{
  const {dir,root,bundle}=taggedFixture(t,[
    {id:'sample_one',category:'C1',tags:[null,red]},
    {id:'sample_two',category:'C2',tags:[blue]},
    {id:'sample_other_q',category:'C3',q:'Q56789',tags:[red.replace('Q12345','Q56789')]},
    {id:'sample_new_model',category:'C4',tags:[red,'Q12345-RED-REMOVABLE_LID']},
    {id:'sample_untagged',category:'C5',tags:[red,null]},
    {id:'sample_unverified',category:'C6',verified:false,tags:[blue]},
  ]);
  const result=await evaluateBundle(dir,join(root,'results'));
  const feedback=readFileSync(join(result.directory,'feedback.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const matches=feedback.filter(f=>f.error_code==='possible_duplicate_tag');
  assert.equal(matches.length,1);
  const pair=matches[0];
  assert.deepEqual([...pair.record_ids].sort(),['asset:sample_one','asset:sample_two']);
  assert.deepEqual(locateFeedback(dir,pair).records.map(r=>r.record_id),pair.record_ids);
  assert.deepEqual(pair.spec_refs.map(r=>r.record_id).sort(),['spec:sample_one@2','spec:sample_two@1']);
  for (const ref of pair.spec_refs) {
    const record=bundle.records.get(ref.record_id);
    assert.equal(ref.spec_version,record.spec_version);
    assert.equal(ref.spec_sha256,record.spec_sha256);
  }
  assert.equal(result.human_gold_count,0);
  assert.equal(readEvaluationBundle(dir).bundleHash,bundle.bundleHash);
});

test('错误标签进入 Spec 诊断，已归并或只有颜色的款式不会收到标签重复反馈', t=>{
  const {bundle}=taggedFixture(t,[
    {id:'original',category:'C1',tags:[red]},
    {id:'alias',category:'C1',tags:[blue],canonical_id:'original'},
    {id:'bad_q',category:'C2',tags:['Q456-RED-OPENABLE-HINGED_LID']},
    {id:'bad_format',category:'C2',tags:['Q12345--HINGED_LID']},
    {id:'paint_one',category:'C2',tags:['Q12345-RED-XXX']},
    {id:'paint_two',category:'C2',tags:['Q12345-BLUE-XXX']},
    {id:'untagged_one',category:'C3',tags:[null],identity:'same-part'},
    {id:'untagged_two',category:'C3',tags:[null],identity:'same-part'},
  ]);
  const {cases}=buildCases(bundle);
  const findings = code => cases.filter(c=>c.diagnostics.some(d=>d.code===code));
  assert.equal(findings('possible_duplicate_tag').length,0);
  const errors=findings('invalid_dedup_tag');
  for (const id of ['bad_format','bad_q']) {
    assert.ok(errors.some(c=>c.card.task_type==='SPEC_QA' && c.record_ids.includes('spec:'+id+'@1')));
  }
  assert.ok(!errors.some(c=>c.record_ids.includes('spec:untagged_one@1')));
  assert.ok(findings('possible_missed_duplicate').some(c=>c.record_ids.includes('asset:untagged_one') &&
    c.record_ids.includes('asset:untagged_two')));
});
