import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {open,get,rows,hash} from '../tools/shared/legacy.mjs';
import {loadPolicyManifest,freezeCase,requireBinding,bindingKind} from '../tools/shared/audit-contract.mjs';
import {prepareP2Ledger,frozenInput,contamination,createReferenceService,evaluateP2} from '../tools/shared/audit-p2.mjs';
import {runAudit} from '../tools/shared/audit-runner.mjs';
import {policyCards,approvedRules} from '../tools/shared/policy-cards.mjs';
import {assessFacts,wikidataFact} from '../tools/shared/audit-evidence.mjs';

const root=join(import.meta.dirname,'../data/reports/agent-review/p1/review.sqlite');
const main=new URL('../data/catalog.sqlite',import.meta.url);
const {manifest}=loadPolicyManifest();
const fact={id:'f',statement:'尾部按动伸缩',evidence_ids:['manual']};
const evidence=[{id:'manual',url:'https://example.invalid/fixture',document_id:'offline_fixture',retrieved_at:'2026-11-24',
  retrieval_status:'retrieved',support:[{fact_id:'f',statement:fact.statement,status:'supported',reviewer:'fixture',locator:'1',excerpt:'按动伸缩'}]}];
const opinion=(decision)=>({decision,rationale:'隔离测试输入',facts:[fact],policy_rule:'TAX-01',
  risk:'unknown',counterexamples:[],unresolved_questions:[]});

test('Active Policy 校验并拒绝错 policy、Spec、证据、同 ID 不同内容，旧事件保留',()=>{
  assert.equal(Object.keys(loadPolicyManifest().historical).length,2);
  assert.equal(manifest.approval_status,'draft');
  const card={case_id:'fixture',split:'definition',task_type:'SPEC_QA',db_snapshot_hash:'1'.repeat(64),
    spec_sha256_if_any:'2'.repeat(64)};
  const binding=freezeCase(card,manifest,evidence);
  for(const [key,value] of [['policy_version','old'],['spec_sha256','3'.repeat(64)],['evidence_hash','4'.repeat(64)],
    ['case_hash',freezeCase({...card,question:'changed'},manifest,evidence).case_hash]]){
    assert.throws(()=>requireBinding({...binding,[key]:value},binding),new RegExp(key));
  }
  assert.equal(bindingKind({rule_version:'legacy'}),'historical_unbound');
  assert.throws(()=>requireBinding({rule_version:'legacy'},binding),/case_id/);
});

test('真实案例分库、政策草稿重开、独立参考、Mock 多角色恢复与评估闭环',async()=>{
  const temp=mkdtempSync(join(tmpdir(),'p2-'));
  const before=hash(readFileSync(main)), source=open(root,{readOnly:true});
  const history=()=>JSON.stringify(rows(source,'SELECT * FROM audit_workbench_events ORDER BY id'));
  const historical=history();
  const devPath=join(temp,'dev.sqlite'), blindPath=join(temp,'blind.sqlite');
  let dev,blind,referenceDb;
  try{
    assert.equal(prepareP2Ledger(source,devPath,'development'),70);
    assert.equal(prepareP2Ledger(source,blindPath,'holdout'),30);
    dev=open(devPath);blind=open(blindPath);
    const refPath=join(temp,'reference.sqlite');
    prepareP2Ledger(source,refPath,'development','reference');
    referenceDb=open(refPath);
    const blindId=get(blind,'SELECT case_id FROM audit_cases LIMIT 1').case_id;
    assert.throws(()=>frozenInput(dev,blindId),/unavailable/);
    assert.throws(()=>frozenInput(blind,blindId),/partition/);
    assert.equal(contamination(dev,blind).length,30);
    assert.equal(get(blind,'SELECT count(*) n FROM audit_opinions').n,0);
    const policy=policyCards(dev), card=policy.list()[0];
    const base={policy_id:card.id,card_hash:card.card_hash,policy_hash:card.policy_hash,choice:card.options[0]};
    policy.save({...base,status:'draft',revision:0},'test-operator');
    dev.close();dev=open(devPath);
    const reopened=policyCards(dev);
    assert.equal(reopened.list()[0].events[0].status,'draft');
    reopened.save({...base,status:'submitted',revision:1},'test-operator');
    assert.throws(()=>reopened.save({...base,status:'approved',revision:2},'test-operator'),/Owner/);
    assert.throws(()=>reopened.save({...base,status:'draft',revision:1},'test-operator'),/revision/);
    const id=get(dev,"SELECT case_id FROM audit_cases WHERE task_type='CATEGORY_SEMANTICS' LIMIT 1").case_id;
    const input=frozenInput(dev,id,evidence), seen=[];
    const opts={input,mode:'triple',models:{reviewer:'mock-only'},runId:'test-run',providerId:'mock',promptVersion:'test-v1',
      provider:async request=>{
        seen.push([request.role,request.previous.length]);
        if(seen.length===1)throw new TypeError('transient');
        return {raw:'fixture',structured:opinion('keep')};
      }};
    const batch=await runAudit(dev,opts);
    assert.deepEqual(seen,[['reviewer',0],['reviewer',0],['skeptic',0],['challenge',2],['arbiter',3]]);
    assert.equal(get(dev,'SELECT count(*) n FROM p2_calls').n,5);
    await runAudit(dev,opts);
    assert.equal(seen.length,5);
    await assert.rejects(runAudit(dev,{...opts,promptVersion:'changed'}),/Frozen runner input/);
    await assert.rejects(runAudit(blind,opts),/partition/);
    assert.throws(()=>createReferenceService(dev,{partition:'development',reviewers:new Map()}),/partition/);
    const refs=createReferenceService(referenceDb,{partition:'development',reviewers:new Map([['a','labeler'],['b','labeler']])});
    const reference={case_id:id,evidence,binding:input.binding,reviewer:'a',answer:opinion('keep'),exposure:'unseen',origin:'human_reference'};
    assert.throws(()=>refs.submit({...reference,origin:'AI'}),/Independent/);
    assert.throws(()=>refs.submit({...reference,exposure:'seen'}),/Independent/);
    refs.submit(reference);refs.submit({...reference,reviewer:'b'});
    const inactive=refs.gold(id,evidence);
    assert.equal(inactive.status,'pending_policy');
    assert.equal(approvedRules(dev).size,0);
    const report=evaluateP2([{...inactive,evidence}],[batch.result]);
    assert.equal(report.decision_agreement.rate,null);
    assert.equal(report.severe_by_impact,null);
    assert.equal(report.invalid.length,0);
    assert.equal(history(),historical);
    assert.equal(hash(readFileSync(main)),before);
  }finally{dev?.close();blind?.close();referenceDb?.close();source.close();rmSync(temp,{recursive:true,force:true});}
});

test('错误注入覆盖无效分类、Q、Spec、哈希、缺失或无关证据及漏去重',()=>{
  const unrelated=structuredClone(evidence);
  unrelated[0].support[0].status='unrelated';
  assert.equal(assessFacts([fact],unrelated)[0].refs[0].support,'unrelated');
  assert.equal(wikidataFact({qcode:'Q1',status:'pending_review',retrieved_at:'date'},{}).exists,true);
  const rows=[];
  function add(task_type,decision,action,opts={}){
    const case_id='fixture:'+rows.length;
    const inputEvidence=opts.evidence??unrelated;
    const binding=freezeCase({case_id,task_type,db_snapshot_hash:'1'.repeat(64),split:'definition',
      spec_sha256_if_any:task_type==='SPEC_QA'?'2'.repeat(64):null},manifest,inputEvidence);
    rows.push([{case_id,task_type,binding,evidence:inputEvidence,label:{action},...opts},
      {case_id,binding,decision,target_id:'invalid-target',facts:[fact]}]);
  }
  add('CATEGORY_SEMANTICS','merge','keep');
  add('QCODE_VALIDITY','exact','invalid');
  add('SPEC_QA','pass','needs_changes',{spec_errors:['missing interaction']});
  add('ASSET_DEDUP_VARIANT','different','same',{evidence:[]});
  const output=evaluateP2(rows.map(x=>x[0]),rows.map(x=>x[1]));
  const defects=output.errors.flatMap(x=>x.defects);
  for(const motif of ['invalid_category_target','wrong_merge','q_relation_unverified','invalid_spec','missed_duplicate','missing_evidence','unsupported_claim'])
    assert.ok(defects.includes(motif),motif);
  const invalid=evaluateP2([rows[2][0]],[{...rows[2][1],binding:{...rows[2][1].binding,spec_sha256:'9'.repeat(64)}}]);
  assert.equal(invalid.invalid.length,1);
});
