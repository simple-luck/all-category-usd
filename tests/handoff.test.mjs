import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {open,init,run,get} from '../tools/shared/legacy.mjs';
import {findings} from '../tools/shared/policy.mjs';
import {loadPolicyManifest,freezeCase,digest} from '../tools/shared/audit-contract.mjs';
import {policyCards,approvedRules} from '../tools/shared/policy-cards.mjs';
import {createReferenceService,evaluateP2} from '../tools/shared/audit-p2.mjs';

function migration(name) {
  return readFileSync(new URL('../data/migrations/'+name+'.sql',import.meta.url),'utf8');
}

const card={
  case_id:'CATEGORY_SEMANTICS:C059',task_type:'CATEGORY_SEMANTICS',split:'definition',
  subject_id:'C059',db_snapshot_hash:'1'.repeat(64),
  contexts:[{category:{id:'C059'},path:[{id:'C021'},{id:'C059'}],siblings:[{id:'C060'}],affected_category_ids:['C059']}]
};
const fact={id:'fixture-fact',statement:'Synthetic object structure',evidence_ids:['fixture-source']};
const evidence=[{id:'fixture-source',url:'https://example.invalid/fixture',retrieved_at:'2026-11-25',
  document_id:'synthetic-fixture',retrieval_status:'retrieved',
  support:[{fact_id:fact.id,statement:fact.statement,status:'supported',reviewer:'fixture',locator:'1',excerpt:'Synthetic only'}]}];
const answer={decision:'keep',rationale:'Synthetic fixture',policy_rule:'TAX-01',risk:'low',
  facts:[fact],counterexamples:[],unresolved_questions:[]};
const {manifest}=loadPolicyManifest();
const binding=freezeCase(card,manifest,evidence);

test('生产可以独立初始化 SQLite 并检查空目录',()=>{
  const db=open(':memory:');
  try {
    init(db);
    assert.equal(get(db,'PRAGMA quick_check').quick_check,'ok');
    assert.equal(findings(db).counts.registered,0);
  }finally{db.close();}
});

test('参考答案必须符合已批准选项且具有有效目标',()=>{
  const approvals=open(':memory:'), ledger=open(':memory:');
  try {
    ledger.exec(migration('audit_ledger')+migration('audit_p2'));
    run(ledger,"INSERT INTO p2_partition VALUES(1,'development','reference')");
    run(ledger,'INSERT INTO audit_cases VALUES(?,?,?,?,?,?)',
      card.case_id,card.task_type,card.split,card.db_snapshot_hash,'fixture',JSON.stringify(card));
    const policies=policyCards(approvals);
    const pen=policies.list().find(p=>p.id==='P2-PEN');
    const choice={policy_id:pen.id,card_hash:pen.card_hash,policy_hash:pen.policy_hash,choice:pen.options[1]};
    policies.save({...choice,status:'submitted',revision:0},'fixture');
    policies.save({...choice,status:'approved',revision:1},'fixture',true);
    const reviewers=new Map(['a','b','c','d','e','f'].map(name=>[name,'labeler']));
    const references=createReferenceService(ledger,{partition:'development',reviewers,ruleApprovals:approvedRules(approvals)});
    const submission={case_id:card.case_id,evidence,binding,origin:'human_reference',exposure:'unseen'};
    for(const target of [null,'C059','unknown']){
      assert.throws(()=>references.submit({...submission,reviewer:'a',
        answer:{...answer,decision:'merge',target_id:target}}),/valid category target/);
    }
    for(const reviewer of ['a','b']){
      references.submit({...submission,reviewer,answer:{...answer,decision:'merge',target_id:'C060'}});
    }
    assert.equal(references.gold(card.case_id,evidence).status,'pending_policy');
    // Old ledgers may already contain an invalid reference pair.
    ledger.exec('DELETE FROM p2_references');
    for(const reviewer of ['c','d']){
      run(ledger,'INSERT INTO p2_references(case_id,case_hash,binding_hash,reviewer,role,payload) VALUES(?,?,?,?,?,?)',
        card.case_id,binding.case_hash,digest(binding),reviewer,'labeler',
        JSON.stringify({binding,role:'labeler',label:{...answer,decision:'merge'}}));
    }
    assert.equal(references.gold(card.case_id,evidence).status,'invalid_reference');
    ledger.exec('DELETE FROM p2_references');
    for(const reviewer of ['e','f'])references.submit({...submission,reviewer,answer});
    const gold=references.gold(card.case_id,evidence);
    assert.equal(gold.status,'independent_gold');
    assert.deepEqual(gold.label,{action:'keep',target_id:null});
    const valid=evaluateP2([{...gold,card,evidence}],[{case_id:card.case_id,binding,...answer}]);
    assert.deepEqual(valid.decision_agreement,{numerator:1,denominator:1,rate:1});
  }finally{approvals.close();ledger.close();}
});

test('无效合并保留诊断且不计入参考一致率',()=>{
  const cases=[{case_id:card.case_id,task_type:card.task_type,card,binding,evidence,
    label:{action:'merge',target_id:null}}];
  const report=evaluateP2(cases,[{case_id:card.case_id,binding,...answer,decision:'merge'}]);
  assert.ok(report.errors[0].defects.includes('invalid_category_target'));
  assert.equal(report.invalid.length,1);
  assert.deepEqual(report.decision_agreement,{numerator:0,denominator:0,rate:null});
  assert.deepEqual(report.by_task_reference.CATEGORY_SEMANTICS,report.decision_agreement);
  assert.deepEqual(report.missing_reference_predictions,[card.case_id]);
});
