import {existsSync,readFileSync} from 'node:fs';
import {open,check,rows,get,run,json,transaction} from './legacy.mjs';
import {actions} from './audit-gold.mjs';
import {digest,freezeCase,requireBinding,loadPolicyManifest} from './audit-contract.mjs';
import {assessFacts} from './audit-evidence.mjs';
import {evaluateGold} from './audit-evaluation.mjs';

const local = path => new URL('../../'+path,import.meta.url);
const ddl=path=>readFileSync(local('data/migrations/'+path),'utf8');
const read=value=>JSON.parse(value);

export function prepareP2Ledger(source, destination, partition, lane='review') {
  check(['development','holdout'].includes(partition)&&['review','reference'].includes(lane)&&
    !existsSync(destination),'Choose a fresh partition database');
  check(!get(source,"SELECT 1 FROM sqlite_schema WHERE name='category_nodes'"),'Use an audit ledger');
  const predicate=partition==='holdout'?"split='holdout'":"split<>'holdout'";
  const cards=rows(source,'SELECT * FROM audit_cases WHERE '+predicate+' ORDER BY case_id');
  const dest=open(destination);
  try {
    transaction(dest,()=>{
      dest.exec(ddl('audit_ledger.sql')+ddl('audit_p2.sql'));
      run(dest,'INSERT INTO p2_partition VALUES(1,?,?)',partition,lane);
      for(const c of cards)run(dest,'INSERT INTO audit_cases VALUES(?,?,?,?,?,?)',
        c.case_id,c.task_type,c.split,c.snapshot_hash,c.rule_version,c.card_json);
    });
  } finally { dest.close(); }
  return cards.length;
}

export function assertPartition(db,partition,lane) {
  const meta=get(db,'SELECT partition,lane FROM p2_partition WHERE id=1');
  check(meta?.partition===partition && (!lane||meta.lane===lane) &&
    !get(db,"SELECT 1 FROM audit_cases WHERE (split='holdout')<>? LIMIT 1",Number(partition==='holdout')),
    'Wrong ledger partition');
}

export function frozenInput(db,id,evidence=[],{partition='development',config=loadPolicyManifest()}={}) {
  assertPartition(db,partition);
  const row=get(db,'SELECT card_json FROM audit_cases WHERE case_id=?',id);
  check(row,'Case unavailable in this partition');
  const card=read(row.card_json);
  return {card,evidence,policy:{approval_status:config.manifest.approval_status,
    allowed_actions:actions[card.task_type],rules:config.policy.rules.filter(rule=>rule.task_type===card.task_type)},
    binding:freezeCase(card,config.manifest,evidence)};
}

export function contamination(development,holdout) {
  assertPartition(development,'development');
  assertPartition(holdout,'holdout');
  const footprint=card=>{
    const contexts=card.contexts??[];
    const titles=contexts.map(x=>String(x.asset?.title??x.category?.name??'').normalize('NFKC')
      .toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')).filter(Boolean);
    const ids=contexts.map(x=>x.asset?.id).filter(Boolean);
    const specs=contexts.flatMap(x=>(x.specs??[]).map(s=>s.sha256).filter(Boolean));
    return {titles,ids,specs};
  };
  const comparable=(x,y)=>x===y||Math.min(x.length,y.length)>=4&&(x.includes(y)||y.includes(x));
  const dev=rows(development,'SELECT card_json FROM audit_cases').map(x=>footprint(read(x.card_json)));
  return rows(holdout,'SELECT card_json FROM audit_cases').map(x=>{
    const card=read(x.card_json), blind=footprint(card);
    const flags=new Set();
    for(const item of dev) {
      if(blind.ids.some(id=>item.ids.includes(id)))flags.add('same_asset');
      if(blind.specs.some(h=>item.specs.includes(h)))flags.add('same_spec');
      if(blind.titles.some(t=>item.titles.some(u=>comparable(t,u))))flags.add('similar_title');
      if(blind.titles.length===2&&item.titles.length===2&&
        blind.titles.every(t=>item.titles.some(u=>comparable(t,u))))flags.add('similar_pair');
    }
    return {case_id:card.case_id,flags:[...flags],historical_exposure:'unknown'};
  });
}

export function validateOpinion(opinion,input) {
  check(actions[input.card.task_type].includes(opinion?.decision)&&typeof opinion.rationale==='string'&&
    opinion.rationale.trim()&&Array.isArray(opinion.facts)&&Array.isArray(opinion.unresolved_questions)&&
    Array.isArray(opinion.counterexamples)&&['low','medium','high','unknown'].includes(opinion.risk)&&
    typeof opinion.policy_rule==='string','Invalid structured opinion');
  check(opinion.facts.every(f=>typeof f.id==='string'&&typeof f.statement==='string'&&Array.isArray(f.evidence_ids)),
    'Invalid fact contract');
  check(opinion.target_id==null||typeof opinion.target_id==='string','Invalid target ID');
  check(new Set(opinion.facts.map(f=>f.id)).size===opinion.facts.length,'Duplicate fact IDs');
  return {...opinion,requires_human:true,state:'proposal',fact_checks:assessFacts(opinion.facts,input.evidence),
    evidence_ids:[...new Set(opinion.facts.flatMap(f=>f.evidence_ids))]};
}

const requiresCategoryTarget=(task,decision)=>task==='CATEGORY_SEMANTICS'&&['merge','move'].includes(decision);

function validReferenceTarget(card,label) {
  if(!requiresCategoryTarget(card.task_type,label.decision))return true;
  const target=label.target_id;
  if(typeof target!=='string'||target.length===0||target===card.subject_id)return false;
  return (card.contexts??[]).some(context=>{
    const descendants=context.affected_category_ids??[];
    return target!==context.category?.id&&!descendants.includes(target)&&
      [...(context.path??[]),...(context.siblings??[])].some(node=>node.id===target);
  });
}

export function createReferenceService(db,{partition,reviewers,ruleApprovals=new Map()}) {
  assertPartition(db,partition,'reference');
  const inputFor=(id,evidence)=>frozenInput(db,id,evidence,{partition});
  function submit({case_id,evidence=[],binding,reviewer,answer,exposure,origin,role='labeler'}) {
    const input=inputFor(case_id,evidence);
    requireBinding(binding,input.binding);
    const allowed=reviewers.get(reviewer);
    check(allowed===role&&origin==='human_reference'&&exposure==='unseen','Independent authorized human reference required');
    const label=validateOpinion(answer,input);
    check(validReferenceTarget(input.card,label),'Reference requires a valid category target from the frozen case');
    check(label.facts.length>0&&label.fact_checks.every(x=>x.state==='supported'),'Reference needs checked supporting facts');
    check(role!=='adjudicator'||get(db,`SELECT count(*) n FROM p2_references
      WHERE case_id=? AND case_hash=? AND binding_hash=? AND role='labeler'`,case_id,binding.case_hash,digest(binding)).n>=2,'Two references required before adjudication');
    const packed={binding,reviewer,role,label,exposure,origin};
    run(db,'INSERT INTO p2_references(case_id,case_hash,binding_hash,reviewer,role,payload) VALUES(?,?,?,?,?,?)',
      case_id,binding.case_hash,digest(binding),reviewer,role,json(packed));
    return packed;
  }
  function gold(case_id,evidence=[]){
    const input=inputFor(case_id,evidence);
    const binding=input.binding;
    const items=rows(db,'SELECT payload FROM p2_references WHERE case_id=? AND binding_hash=?',case_id,digest(binding))
      .map(r=>read(r.payload));
    const labels=items.filter(x=>x.role==='labeler');
    const judges=items.filter(x=>x.role==='adjudicator');
    const signature=x=>json([x.label.decision,x.label.target_id??null,x.label.policy_rule]);
    const reference=judges.length===1?judges[0]:judges.length===0&&labels.length>=2&&
      labels.every(x=>signature(x)===signature(labels[0]))?labels[0]:null;
    const approval=ruleApprovals.get(reference?.label.policy_rule);
    const valid=reference&&validReferenceTarget(input.card,reference.label);
    const approved=valid&&approval?.status==='approved'&&approval.policy_hash===binding.policy_hash&&
      typeof approval.allows==='function'&&approval.allows(input.card,reference.label)===true;
    return {case_id,task_type:binding.task_type,binding,label:approved?
      {action:reference.label.decision,target_id:reference.label.target_id??null}:null,
      status:!reference?'awaiting_independent_reference':!valid?'invalid_reference':
        approved?'independent_gold':'pending_policy'};
  }
  return {inputFor,submit,gold};
}

const negative=new Set(['exclude','out_of_scope','invalid','same','needs_changes','pending','uncertain']);
const abstain=new Set(['pending','uncertain']);
export function evaluateP2(cases,predictions) {
  const known=new Map(cases.map(row=>[row.case_id,row]));
  check(known.size===cases.length&&new Set(predictions.map(p=>p.case_id)).size===predictions.length,'Duplicate evaluation ID');
  const valid=[],invalid=[],errors=[];
  let citations=0, supported=0;
  for(const p of predictions){
    const c=known.get(p.case_id);
    try {
      check(c,'Unknown case');
      requireBinding(p.binding,c.binding);
      check(actions[c.task_type].includes(p.decision),'Invalid action');
      const facts=assessFacts(p.facts??[],c.evidence??[]);
      citations+=facts.flatMap(f=>f.refs).length;
      supported+=facts.flatMap(f=>f.refs).filter(r=>r.support==='supported').length;
      const unsupported=facts.flatMap(f=>f.refs).filter(r=>r.support!=='supported');
      const defects=[];
      if(unsupported.some(r=>!r.exists))defects.push('missing_evidence');
      if(unsupported.some(r=>r.support==='unrelated'||r.support==='contradicted'))defects.push('unsupported_claim');
      if(!abstain.has(p.decision)&&!facts.some(f=>f.state==='supported'))defects.push('unsubstantiated_decision');
      const categoryTargetInvalid=requiresCategoryTarget(c.task_type,p.decision)&&
        (typeof p.target_id!=='string'||!p.target_id||(c.valid_targets!=null?
          !c.valid_targets.includes(p.target_id):!validReferenceTarget(c.card??{task_type:c.task_type},p)));
      if(categoryTargetInvalid)defects.push('invalid_category_target');
      if(c.task_type==='QCODE_VALIDITY'&&['exact','broader','narrower','related'].includes(p.decision)&&
        !(c.verified_q_relations??[]).some(q=>q.qcode===p.target_id&&q.relation===p.decision))defects.push('q_relation_unverified');
      if(c.task_type==='SPEC_QA'&&p.decision==='pass'&&c.spec_errors?.length)defects.push('invalid_spec');
      const structuralDefects=defects.filter(code=>['invalid_category_target','q_relation_unverified','invalid_spec'].includes(code));
      if(c.label&&(p.decision!==c.label.action||(c.label.target_id??null)!==(p.target_id??null))){
        const type=c.task_type;
        if(type==='CATEGORY_SEMANTICS'&&p.decision==='merge')defects.push('wrong_merge');
        if(type==='ASSET_DEDUP_VARIANT'&&c.label.action==='same'&&['variant','different'].includes(p.decision))defects.push('missed_duplicate');
        if(type==='ASSET_DEDUP_VARIANT'&&c.label.action!=='same'&&p.decision==='same')defects.push('wrong_dedup');
        if((negative.has(c.label.action)&&['in_scope','exact','pass'].includes(p.decision))||
          (type==='QCODE_VALIDITY'&&['exact','broader','narrower','related'].includes(p.decision)))
          defects.push('wrong_approval');
        if(abstain.has(p.decision)&&!abstain.has(c.label.action))defects.push('wrong_abstention');
      }
      if(defects.length)errors.push({case_id:p.case_id,defects,
        impact:p.state==='applied'?'application':p.state==='machine_passed'?'approval':'proposal'});
      if(structuralDefects.length){
        invalid.push({case_id:p.case_id,reason:structuralDefects.join(', ')});
        continue;
      }
      valid.push({...p,verified_evidence_ids:[...new Set(facts.flatMap(f=>f.refs.filter(r=>r.exists).map(r=>r.id)))]});
    }catch(e){invalid.push({case_id:p.case_id,reason:e.message});}
  }
  const base=evaluateGold(cases,valid);
  const evaluable=valid.filter(p=>known.get(p.case_id).label);
  const matches=(p)=>known.get(p.case_id).label.action===p.decision&&
    (known.get(p.case_id).label.target_id??null)===(p.target_id??null);
  const ratio=(n,d)=>({numerator:n,denominator:d,rate:d?n/d:null});
  const severe=errors.filter(e=>e.defects.some(x=>['wrong_merge','missed_duplicate','wrong_dedup','wrong_approval'].includes(x)));
  const examined=new Set(evaluable.map(x=>x.case_id));
  const referenceEvaluated=evaluable.length||errors.some(e=>known.get(e.case_id).label);
  return {...base,decision_agreement:ratio(evaluable.filter(matches).length,evaluable.length),
    evidence_support:ratio(supported,citations),
    by_task_reference:Object.fromEntries([...new Set(cases.map(c=>c.task_type))].map(type=>{
      const sample=evaluable.filter(p=>known.get(p.case_id).task_type===type);
      return [type,ratio(sample.filter(matches).length,sample.length)];
    })),severe_by_impact:referenceEvaluated?Object.fromEntries(['proposal','approval','application']
      .map(impact=>[impact,severe.filter(e=>e.impact===impact).length])):null,
    correct_abstention:evaluable.length?evaluable.filter(p=>abstain.has(p.decision)&&matches(p)).length:null,
    missing_reference_predictions:cases.filter(c=>c.label&&!examined.has(c.case_id)).map(c=>c.case_id),invalid,errors};
}
