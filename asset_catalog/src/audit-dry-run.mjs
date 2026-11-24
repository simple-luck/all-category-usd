import {check,hash,json,rows,run,transaction,validQ} from './legacy.mjs';
import {normalize,parseSpec,scopeFor} from './policy.mjs';
import {lookup} from './wikidata.mjs';

const taskRole={
  CATEGORY_SEMANTICS:'TaxonomyJudge', SCOPE_BOUNDARY:'PolicyJudge',
  QCODE_VALIDITY:'OntologyVerifier', ASSET_DEDUP_VARIANT:'IdentityJudge', SPEC_QA:'SpecJudge'
};
const abstain=task=>task==='ASSET_DEDUP_VARIANT'?'uncertain':'pending';
const urlFor=q=>'https://www.wikidata.org/wiki/'+q;
const officialRecord=r=>validQ(r?.qcode)&&r?.url===urlFor(r.qcode)&&r.status==='pending_review'&&
  typeof r.label==='string'&&r.label.trim()&&Number.isFinite(Date.parse(r.retrieved_at));
const byId=(a,b)=>a.case_id.localeCompare(b.case_id);

function choose(ledger,count) {
  const all=rows(ledger,`SELECT * FROM audit_cases WHERE split IN ('definition','calibration')
    ORDER BY CASE WHEN split='definition' THEN 0 ELSE 1 END,case_id`);
  const queues=Object.keys(taskRole).map(task=>{
    const queue=all.filter(c=>c.task_type===task).map(c=>({...c,card:JSON.parse(c.card_json)}));
    queue.sort((a,b)=>Number(b.card.subject_id==='ruler_triangular_scale')-Number(a.card.subject_id==='ruler_triangular_scale')||byId(a,b));
    const first=['typical','boundary','counterexample','pending'].map(stratum=>queue.find(c=>c.card.stratum===stratum)).filter(Boolean);
    const forced=queue.find(c=>c.card.subject_id==='ruler_triangular_scale');
    return [...new Set([...(forced?[forced]:[]),...first,...queue])];
  });
  const selected=[];
  while(selected.length<count) {
    const before=selected.length;
    for(const q of queues) if(q.length&&selected.length<count) selected.push(q.shift());
    check(selected.length>before,'定标和校准案例不足以完成试运行');
  }
  return selected;
}

function subjectQs(card) {
  return [...new Set(card.contexts.flatMap(c=>[c.category.legacy_qcode,c.asset?.legacy_qcode,
    ...c.q_mappings.map(q=>q.qcode),...c.specs.map(s=>s.raw_qcode)]).filter(validQ))].sort();
}

function primary(task,card,entities) {
  const c=card.contexts[0];
  const base={decision:abstain(task),evidence_ids:[],verified_evidence_ids:[],counterexamples:[],
    unresolved_questions:[],rationale:''};
  if(task==='CATEGORY_SEMANTICS') {
    const sameNames=c.siblings.filter(n=>normalize(n.name)===c.category.normalized_name);
    if(sameNames.length) base.counterexamples.push('同目录同规范名 '+sameNames.map(n=>n.id).join('、'));
    if(c.children.length) base.counterexamples.push('有子节点 '+c.children.length+' 个，目录和物品类型角色需分别核对。');
    if(c.category.kind==='legacy_subtype') base.counterexamples.push('历史子类型需核对当前交叉归属。');
    base.evidence_ids=[c.category.source];
    base.rationale='核对父链、子项和同名邻居，归属仍需完整物品功能及边界证据。';
    base.unresolved_questions.push('同级交叉、排除定义及真实物品例证是否齐全？');
  } else if(task==='SCOPE_BOUNDARY') {
    const traits=JSON.parse(c.asset?.traits??'null');
    base.decision=scopeFor(traits);
    base.evidence_ids=[c.asset?'db:asset:'+c.asset.id:c.category.source];
    base.rationale=traits?'依据记录中的结构化特征运行既有范围规则。':'记录缺少可追溯的主体材料及关键交互特征。';
    if(base.decision==='pending') base.unresolved_questions.push('主体材料、使用场景、完整性和关键交互。');
  } else if(task==='QCODE_VALIDITY') {
    const qs=subjectQs(card);
    const matches=qs.map(q=>entities.get(q)).filter(Boolean);
    base.evidence_ids=[...c.q_mappings.map(q=>'db:q:'+q.id),...matches.map(e=>e.evidence_id)];
    base.verified_evidence_ids=matches.map(e=>e.evidence_id);
    base.entity_evidence=matches;
    base.rationale=matches.length?'工具证据确认条目存在及已读取的标签，交付语义关系仍待复核。':'当前批次无可采信外部实体证据。';
    if(qs.length>1) base.counterexamples.push('记录关联多个 Q：'+qs.join('、'));
    base.unresolved_questions.push('实体层级、用途与类别交付范围是否吻合？');
    if(qs.some(q=>!entities.has(q))) base.unresolved_questions.push('缺少外部证据：'+qs.filter(q=>!entities.has(q)).join('、'));
  } else if(task==='ASSET_DEDUP_VARIANT') {
    const [a,b]=card.contexts.map(ctx=>ctx.asset);
    base.evidence_ids=[a,b].filter(Boolean).map(a=>'db:asset:'+a.id);
    const sameIdentity=a?.identity&&normalize(a.identity)===normalize(b?.identity);
    base.decision=sameIdentity?'same':'uncertain';
    base.rationale=sameIdentity?'两个记录使用同一规范身份键，仍需来源支持。':'仅凭目录、标题或共用文档不能建立物理身份。';
    base.unresolved_questions.push('需要可定位的型号、形态、结构及交互对比。');
  } else if(task==='SPEC_QA') {
    const s=c.specs.find(s=>s.sha256===card.spec_sha256_if_any);
    const body=s?.markdown??'';
    const parsed=parseSpec(Buffer.from(body));
    const issues=[...parsed.errors];
    if(s&&s.sha256!==hash(body)) issues.push('正文哈希不一致');
    base.decision=issues.length?'needs_changes':'pending';
    base.evidence_ids=s?['db:spec:'+s.sha256]:[];
    base.counterexamples=issues;
    base.rationale=issues.length?'现有解析器检出可定位问题。':'元数据和章节机械检查通过，建模和物理承诺仍待独立研判。';
    base.unresolved_questions.push('现实来源、尺寸充分性、机件行为及去品牌。');
  }
  return base;
}

function skeptical(task,card) {
  const c=card.contexts[0];
  const evidence=card.evidence_ids.filter(id=>id.startsWith('db:asset:')||id===c.category.source);
  const issues={
    CATEGORY_SEMANTICS:'相同主功能可能因场景、物种、材料命名反复拆分；用途相近也可能因机构不同构成独立物品。',
    SCOPE_BOUNDARY:'硬壳或标签不足以证明关键动作是刚体交互；套装组件也可能没有独立日常用途。',
    QCODE_VALIDITY:'同名条目、类别页、相关实体和上位类都可能不覆盖实际交付边界。',
    ASSET_DEDUP_VARIANT:'不同款式可能共用手册，换色或开合状态也可能以不同名称出现。',
    SPEC_QA:'章节齐全仍可能缺关键尺寸、支撑约束，或承诺未经实现的实物功能。'
  };
  return {decision:abstain(task),evidence_ids:evidence,verified_evidence_ids:[],counterexamples:[issues[task]],
    unresolved_questions:['需要核对反例是否适用于该记录。'],rationale:'独立反证检查只读取冻结卡片。'};
}

const actionRule={CATEGORY_SEMANTICS:'TAX-01',SCOPE_BOUNDARY:'SCOPE-01',QCODE_VALIDITY:'Q-01',
  ASSET_DEDUP_VARIANT:'IDENT-01',SPEC_QA:'SPEC-01'};

export async function dryRun(ledger,count=20,{wikidataEvidence=[],online=false,cache='asset_catalog/reports/agent-review/cache'}={}) {
  check(Number.isInteger(count)&&count>=20&&count<=50,'试运行案例数量须在 20–50');
  check(Array.isArray(wikidataEvidence)&&wikidataEvidence.every(officialRecord),'实体证据需为带时间戳的 Wikidata 实体记录');
  const selected=choose(ledger,count);
  const missing=[...new Set(selected.filter(r=>r.task_type==='QCODE_VALIDITY').flatMap(r=>subjectQs(r.card)))];
  const supplied=new Map(wikidataEvidence.map(r=>[r.qcode,r]));
  const fetched=[];
  if(online) {
    const queue=missing.filter(q=>!supplied.has(q));
    for(let i=0;i<queue.length;i+=10) fetched.push(...await lookup(queue.slice(i,i+10),cache,{online}));
  }
  const entities=new Map([...wikidataEvidence,...fetched].filter(officialRecord).map(r=>[r.qcode,
    {...r,source_kind:'wikidata',evidence_id:'wikidata:'+r.qcode+':'+hash(json(r))}]));
  const runVersion='p1-mechanical-v1-'+hash(json([selected.map(c=>c.case_id),[...entities.values()]])).slice(0,12);
  const opinions=[], decisions=[], disputes=[];
  let reused=0;
  for(const row of selected) {
    const start=performance.now();
    const task=row.task_type, card=row.card, role=taskRole[task];
    const base={case_id:row.case_id,task_type:task,rule_version:row.rule_version,snapshot_hash:row.snapshot_hash,
      run_version:runVersion,engine:'deterministic-local',provider:'local',cost_usd:0,cost_status:'not_billed',
      affected_ids:card.affected_ids??[],spec_sha256:card.spec_sha256_if_any,requires_human:true,
      policy_gate:'P1 pending human calibration'};
    const judge=primary(task,card,entities), other=skeptical(task,card);
    const conflict=judge.decision!==other.decision||(judge.counterexamples?.length??0)>0;
    const final={...judge,conflict,state:conflict?'contested':'human_required',
      counterexamples:[...judge.counterexamples,...other.counterexamples],
      unresolved_questions:[...judge.unresolved_questions,...other.unresolved_questions],
      evidence_ids:[...new Set([...judge.evidence_ids,...other.evidence_ids])],
      rationale:conflict?'观察到差异或反例，送人工核对。':'保留证据及初检结果，送人工核对。'};
    const data=[[role,judge],['Skeptic',other],['Arbiter',final]];
    const packed=data.map(([agent,d])=>({...base,agent,role:agent,state:'human_required',conflict:false,...d,
      rule_ids:[actionRule[task]],elapsed_ms:Math.round(performance.now()-start)}));
    const prior=rows(ledger,'SELECT role,opinion_json FROM audit_opinions WHERE case_id=? AND run_version=?',row.case_id,runVersion);
    const existing=new Map(prior.map(r=>[r.role,JSON.parse(r.opinion_json)]));
    transaction(ledger,()=>{
      for(const o of packed) {
        const previous=existing.get(o.agent);
        if(previous){reused++;opinions.push(previous);continue;}
        run(ledger,'INSERT INTO audit_opinions(case_id,run_version,role,opinion_json) VALUES(?,?,?,?)',
          row.case_id,runVersion,o.agent,json(o));
        opinions.push(o);
      }
    });
    const decision=existing.get('Arbiter')??packed.at(-1);
    decisions.push(decision);
    if(decision.conflict) disputes.push({case_id:row.case_id,judge:judge.decision,skeptic:other.decision,
      counterexamples:decision.counterexamples,unresolved_questions:decision.unresolved_questions,status:'open'});
  }
  const costs={provider_calls:0,provider_cost_usd:0,wikidata_entities:entities.size,
    online_lookup_results:fetched.length,unavailable_entities:missing.filter(q=>!entities.has(q)),resume_reused_opinions:reused};
  return {run_version:runVersion,cases:selected.length,opinions,decisions,disputes,costs,
    quality:{holdout:0,production_writes:0,machine_passed:0,human_required:decisions.length}};
}
