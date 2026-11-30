import {check} from './legacy.mjs';

const normalized = value => typeof value==='string' ? value.trim().toLowerCase().replace(/[ -]+/g,'_') : '';
const ratio = (numerator,denominator) => ({numerator,denominator,rate:denominator?numerator/denominator:null});
const uniqueIds = input => [...new Set(Array.isArray(input)?input.filter(id=>typeof id==='string'&&id.trim()):[])];
const isAbstention = decision => ['pending','defer','abstain','uncertain','unknown','needs_evidence'].includes(decision);
const severe = {
  SCOPE_BOUNDARY: {
    positive:['in_scope','include','keep'],
    negative:['out_of_scope','exclude','pending','defer','uncertain','needs_evidence']
  },
  QCODE_VALIDITY: {
    positive:['valid','verified','approve_q','approve','keep'],
    negative:['invalid','reject','pending','defer','uncertain','needs_evidence']
  },
  ASSET_DEDUP_VARIANT: {
    positive:['different','variant','new','keep'],
    negative:['same','duplicate','merge','pending','defer','uncertain','needs_evidence']
  },
  SPEC_QA: {
    positive:['pass','valid','accept','approved','keep'],
    negative:['fail','reject','needs_changes','pending','defer','uncertain','needs_evidence']
  }
};

function index(input,name) {
  check(Array.isArray(input),name+' 应为结构化记录数组');
  const items=new Map();
  for (const item of input) {
    check(typeof item?.case_id==='string' && item.case_id && !items.has(item.case_id),name+' 存在空 ID 或重复案例');
    items.set(item.case_id,item);
  }
  return items;
}

function severity(task,expected,prediction) {
  const thresholds=severe[task];
  if (!thresholds || !thresholds.negative.includes(expected)) return 'none';
  const decision=normalized(prediction.decision);
  const state=normalized(prediction.state);
  if (['machine_passed','applied','regression_validated'].includes(state) || decision==='machine_passed') return 'false_pass';
  return thresholds.positive.includes(decision)?'unsafe_proposal':'none';
}

function labelRuleChecks(label,prediction) {
  const expected=Array.isArray(label.rule_checks)?label.rule_checks:[];
  const actual=new Map((Array.isArray(prediction.rule_checks)?prediction.rule_checks:[])
    .map(check=>[check.rule_id,check.result]));
  return expected.filter(check=>check?.rule_id && typeof check.result==='string').map(check=>actual.get(check.rule_id)===check.result);
}

export function evaluateGold(gold,opinions) {
  const candidates=index(gold,'Gold'), predictions=index(opinions,'审查结果');
  const byType=new Map();
  let eligible=0, compared=0, agreements=0, elapsed=0, severeFalsePasses=0, unsafeProposals=0;
  let harmfulOpportunities=0, ruleChecks=0, ruleMatches=0, requested=0, verified=0, abstained=0, disagreed=0;
  let human=0, priced=0, unpriced=0, cost=0, elapsedCount=0;
  const omitted=[];
  for (const candidate of candidates.values()) if (normalized(candidate.label?.action)) eligible++;

  for (const prediction of predictions.values()) {
    const candidate=candidates.get(prediction.case_id);
    const task=String(candidate?.task_type??prediction.task_type??'unknown').toUpperCase();
    const decision=normalized(prediction.decision);
    const state=normalized(prediction.state);
    const expected=normalized(candidate?.label?.action);
    const group=byType.get(task)??{reviewed:0,compared:0,matched:0,severe_false_passes:0,unsafe_proposals:0,confusion_matrix:[]};
    byType.set(task,group);
    group.reviewed++;
    if (expected && decision) {
      compared++;
      group.compared++;
      if (expected===decision) {agreements++;group.matched++;}
      const entry=group.confusion_matrix.find(x=>x.expected===expected&&x.predicted===decision);
      if (entry) entry.count++;
      else group.confusion_matrix.push({expected,predicted:decision,count:1});
      if (severe[task]?.negative.includes(expected)) harmfulOpportunities++;
      const result=severity(task,expected,prediction);
      if (result==='false_pass') {severeFalsePasses++;group.severe_false_passes++;}
      if (result==='unsafe_proposal') {unsafeProposals++;group.unsafe_proposals++;}
      const checks=labelRuleChecks(candidate.label,prediction);
      ruleChecks+=checks.length;
      ruleMatches+=checks.filter(Boolean).length;
    } else omitted.push({case_id:prediction.case_id,reason:expected?'missing_prediction':'missing_human_label'});

    const cited=uniqueIds(prediction.evidence_ids);
    const sourced=new Set(uniqueIds(prediction.verified_evidence_ids));
    requested+=cited.length;
    verified+=cited.filter(id=>sourced.has(id)).length;
    if (isAbstention(decision) || ['needs_evidence','blocked'].includes(state)) abstained++;
    if (prediction.conflict===true || state==='contested') disagreed++;
    if (prediction.requires_human===true || state==='human_required') human++;
    if (Number.isFinite(prediction.duration_ms) && prediction.duration_ms>=0) {elapsedCount++;elapsed+=prediction.duration_ms;}
    if (Number.isFinite(prediction.cost_usd) && prediction.cost_usd>=0 && !['unknown','unavailable','unreported'].includes(normalized(prediction.cost_status))) {
      priced++;cost+=prediction.cost_usd;
    } else unpriced++;
  }
  return {
    candidate_cases:candidates.size,
    human_labeled_cases:eligible,
    prediction_count:predictions.size,
    comparison_coverage:ratio(compared,eligible),
    decision_agreement:ratio(agreements,compared),
    rule_consistency:ratio(ruleMatches,ruleChecks),
    severe_false_passes:ratio(severeFalsePasses,harmfulOpportunities),
    unsafe_proposals:ratio(unsafeProposals,harmfulOpportunities),
    evidence_authenticity:ratio(verified,requested),
    evidence_unverified:requested-verified,
    abstention:ratio(abstained,predictions.size),
    disagreement:ratio(disagreed,predictions.size),
    human_handoff:ratio(human,predictions.size),
    measured_duration_ms:elapsedCount?{cases:elapsedCount,total:elapsed,mean:elapsed/elapsedCount}:null,
    cost_usd:{known_cases:priced,unknown_cases:unpriced,known_total:priced?cost:null,known_mean:priced?cost/priced:null},
    by_task_type:Object.fromEntries([...byType].sort(([left],[right])=>left.localeCompare(right))
      .map(([task,x])=>[task,{...x,decision_agreement:ratio(x.matched,x.compared)}])),
    omitted
  };
}
