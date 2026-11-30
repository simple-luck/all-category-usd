import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,readdirSync,rmdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {open,init,importLegacy,get} from '../tools/shared/legacy.mjs';
import {baselineSnapshot,contextBuilder} from '../tools/shared/audit-baseline.mjs';
import {buildGold,goldExport,importLabels,selectCases,candidatePool} from '../tools/shared/audit-gold.mjs';
import {dryRun} from '../tools/shared/audit-dry-run.mjs';
import {evaluateGold} from '../tools/shared/audit-evaluation.mjs';
import {review} from '../tools/shared/review.mjs';
import {propose} from '../tools/shared/proposals.mjs';

test('P0 恢复演练与 P1 盲测隔离、重复运行、人工双标及争议裁决',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'audit-workflow-'));
  const source=new URL('../docs/category_tree (2)(2).html',import.meta.url);
  const snapshot=join(dir,'snapshot'), live=join(dir,'live.sqlite');
  function remove(path) {
    for(const entry of readdirSync(path,{withFileTypes:true})){
      if(entry.isDirectory()) remove(join(path,entry.name)); else unlinkSync(join(path,entry.name));
    }
    rmdirSync(path);
  }
  try {
    const initial=open(live);
    try {
      init(initial); importLegacy(initial,readFileSync(source));
      propose(initial,join(dir,'initial-reviews'),join(dir,'initial-reports'));
      review(initial,'test-reviewer',JSON.parse(readFileSync(new URL('../data/reviews/approved_structure_20261122.json',import.meta.url),'utf8')));
    } finally {initial.close();}
    const before=readFileSync(live);
    const p0=await baselineSnapshot(live,fileURLToPath(source),snapshot);
    assert.equal(p0.recovery,'passed');
    assert.equal(p0.baseline.specs,119);
    assert.deepEqual(readFileSync(live),before);
    const db=open(join(snapshot,'catalog.sqlite'),{readOnly:true}),ledger=open(':memory:');
    try {
      const ctx=contextBuilder(db,p0.snapshot_sha256)('spec','ruler_triangular_scale@1');
      assert.match(ctx.specs[0].markdown,/Q104555/);
      assert.ok(ctx.q_mappings.some(q=>q.qcode==='Q1257896'));
      const pool=candidatePool(db), chosen=selectCases(pool);
      assert.equal(new Set(chosen.flatMap(c=>c.keys)).size,chosen.flatMap(c=>c.keys).length);
      const p1=buildGold(db,ledger,p0.snapshot_sha256,join(dir,'gold'));
      assert.equal(p1.selected,100);
      assert.equal(get(ledger,"SELECT count(*) n FROM audit_cases WHERE split='holdout'").n,30);
      const pilot=await dryRun(ledger,20);
      const again=await dryRun(ledger,20);
      assert.equal(pilot.cases,20);
      assert.equal(again.costs.resume_reused_opinions,60);
      assert.equal(pilot.quality.machine_passed,0);
      const draft={rules:[{id:'Q-01'}],approval_status:'draft'};
      const card=JSON.parse(get(ledger,"SELECT card_json FROM audit_cases WHERE case_id='QCODE_VALIDITY:ruler_triangular_scale'").card_json);
      const label={action:'pending',reason:'隔离测试',rule_ids:['Q-01'],evidence_ids:[card.evidence_ids[0]],dispute_kind:'fact'};
      const entry=(reviewer,role,body=label)=>({case_id:card.case_id,reviewer,role,label:body});
      assert.throws(()=>importLabels(ledger,[entry('t3','adjudicator')],draft),/两个独立/);
      importLabels(ledger,[entry('t1','labeler'),entry('t2','labeler',{...label,action:'exact'})],draft);
      assert.equal(goldExport(ledger,draft).find(g=>g.case_id===card.case_id).status,'contested');
      importLabels(ledger,[entry('t3','adjudicator')],draft);
      const gold=goldExport(ledger,draft);
      assert.equal(gold.filter(g=>g.label).length,0);
      assert.ok(evaluateGold(gold,pilot.decisions));
    } finally {db.close();ledger.close();}
  } finally {remove(dir);}
});
