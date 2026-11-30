import {check,get,json,rows,run,transaction} from './legacy.mjs';
import {actions} from './audit-gold.mjs';

export function importDevelopmentOpinions(ledger,opinions,runVersion) {
  check(typeof runVersion==='string'&&runVersion.startsWith('agent-p1-')&&Array.isArray(opinions),'仅接受开发集 Agent 判断批次');
  return transaction(ledger,()=>{
    for(const o of opinions) {
      const row=get(ledger,'SELECT card_json,split FROM audit_cases WHERE case_id=?',o.case_id);
      check(row&&row.split!=='holdout','Agent 判断只能使用开发案例');
      const card=JSON.parse(row.card_json);
      check(actions[card.task_type].includes(o.decision)&&
        ['PolicyJudge','TaxonomyJudge','OntologyVerifier','IdentityJudge','SpecJudge','Skeptic'].includes(o.role)&&
        o.requires_human===true&&typeof o.rationale==='string'&&o.rationale.trim()&&
        Array.isArray(o.evidence_ids)&&o.evidence_ids.length&&o.evidence_ids.every(e=>card.evidence_ids.includes(e))&&
        Array.isArray(o.affected_ids)&&o.affected_ids.every(id=>card.affected_ids.includes(id))&&
        Array.isArray(o.counterexamples)&&Array.isArray(o.unresolved_questions),'Agent 判断格式或引用无效 '+o.case_id);
      const payload={...o,task_type:card.task_type,rule_version:card.rule_version,state:'proposal',
        db_snapshot_hash:card.db_snapshot_hash,model_id:'Codex independent subagent',cost_usd:null,cost_status:'unmetered'};
      const previous=get(ledger,'SELECT opinion_json FROM audit_opinions WHERE case_id=? AND run_version=? AND role=?',o.case_id,runVersion,o.role);
      check(!previous||previous.opinion_json===json(payload),'已有 Agent 判断，使用新批次');
      run(ledger,'INSERT INTO audit_opinions(case_id,run_version,role,opinion_json) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',
        o.case_id,runVersion,o.role,json(payload));
    }
    const groups=new Map();
    for(const row of rows(ledger,"SELECT * FROM audit_opinions WHERE run_version=? AND role<>'Arbiter' ORDER BY case_id,role",runVersion)){
      if(!groups.has(row.case_id)) groups.set(row.case_id,[]);
      groups.get(row.case_id).push(JSON.parse(row.opinion_json));
    }
    const decisions=[];
    for(const [case_id,items] of groups) {
      if(!items.some(o=>o.role==='Skeptic') || !items.some(o=>o.role!=='Skeptic')) continue;
      const first=items.find(o=>o.role!=='Skeptic');
      const conflict=new Set(items.map(o=>o.decision)).size>1;
      const d={case_id,task_type:first.task_type,role:'Arbiter',decision:first.decision,
        rule_version:first.rule_version,db_snapshot_hash:first.db_snapshot_hash,state:'human_required',
        requires_human:true,conflict,independent_decisions:items.map(o=>({role:o.role,decision:o.decision})),
        evidence_ids:[...new Set(items.flatMap(o=>o.evidence_ids))],
        counterexamples:[...new Set(items.flatMap(o=>o.counterexamples))],
        affected_ids:[...new Set(items.flatMap(o=>o.affected_ids))],
        unresolved_questions:[...new Set(items.flatMap(o=>o.unresolved_questions))],
        rationale:conflict?'初审与反证意见分歧，保留初审建议供人工比较。':'独立意见一致，仍进入 P1 人工校准。',
        cost_usd:null,cost_status:'unmetered'};
      run(ledger,`INSERT INTO audit_opinions(case_id,run_version,role,opinion_json) VALUES(?,?,'Arbiter',?)
        ON CONFLICT(case_id,run_version,role) DO UPDATE SET opinion_json=excluded.opinion_json`,case_id,runVersion,json(d));
      decisions.push(d);
    }
    return {run_version:runVersion,cases:groups.size,opinion_count:[...groups.values()].flat().length,
      paired:decisions.length,decisions,conflicts:decisions.filter(d=>d.conflict),provider_cost_usd:null,
      cost_status:'Codex 子 Agent 调用真实发生，接口未返回逐次账单'};
  });
}
