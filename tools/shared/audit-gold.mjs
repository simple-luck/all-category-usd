import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {check,hash,json,rows,get,run,transaction,write} from './legacy.mjs';
import {contextBuilder} from './audit-baseline.mjs';
import {duplicates,parseSpec} from './policy.mjs';
import {csv} from './proposals.mjs';

export const seed='20261123-gold-v1';
export const ruleVersion='draft-20261123';
export const actions={
  CATEGORY_SEMANTICS:['keep','move','promote','subtype','merge','exclude','pending'],
  SCOPE_BOUNDARY:['in_scope','out_of_scope','pending'],
  QCODE_VALIDITY:['exact','broader','narrower','related','invalid','pending'],
  ASSET_DEDUP_VARIANT:['same','variant','different','uncertain'],
  SPEC_QA:['pass','needs_changes','pending']
};
const quotas=[['CATEGORY_SEMANTICS',11,28,16],['SCOPE_BOUNDARY',3,7,5],['QCODE_VALIDITY',2,5,3],
  ['ASSET_DEDUP_VARIANT',2,5,3],['SPEC_QA',2,5,3]];
const strata=['typical','boundary','counterexample','pending'];
const focus=new Map(Object.entries({C021:'typical',C059:'typical',C072:'counterexample',C383:'boundary',
  C384:'boundary',C390:'counterexample',C492:'boundary',C178:'pending'}));
const questions={
  CATEGORY_SEMANTICS:'此条适合作为物品类型或导航吗？主功能、范围、相邻条目和资产影响是什么？',
  SCOPE_BOUNDARY:'这是完整独立物品吗？日常用途、刚性主体、关键交互和例外是否有证据？',
  QCODE_VALIDITY:'原始编号及其关系有何证据？实体是否覆盖拟交付的物品范围？',
  ASSET_DEDUP_VARIANT:'比对实体、结构、交互及来源。这两条是同物、不同款、不同物品还是证据不足？',
  SPEC_QA:'按对应内容哈希检查元数据、建模尺寸、机构、刚体交互和可定位的来源依据。'
};
export function candidatePool(db) {
  const nodes=rows(db,'SELECT * FROM category_nodes ORDER BY id');
  const assets=rows(db,'SELECT * FROM assets ORDER BY id');
  const byId=new Map(assets.map(a=>[a.id,a]));
  const pool=[];
  function add(task,type,id,tier,tags,keys=[type+':'+id],compare=null,priority=false) {
    pool.push({case_id:task+':'+id,task_type:task,subject_type:type,subject_id:id,stratum:tier,
      risk_tags:tags,keys,compare,priority});
  }
  for(const c of nodes) {
    const migration=c.kind==='legacy_subtype'||c.legacy_kind==='group'&&c.kind==='object_type';
    const boundary=/套装|收纳|容器|组合|公共|专用|托盘/.test(c.name);
    add('CATEGORY_SEMANTICS','category',c.id,focus.get(c.id)??(migration?'counterexample':boundary?'boundary':
      c.legacy_qcode?'typical':'pending'),['分类语义',...(migration?['迁移影响']:[]),...(boundary?['相邻功能交叉']:[])],
      undefined,null,focus.has(c.id));
    const soft=/软|拖把|网|纸巾|玩偶|卷纸/.test(c.name);
    const special=/食品|盆栽|汁|饮品|牛奶|包装|专业|托运|套装|门锁|杯盖|笔盖|柜门|抄网|附件/.test(c.name);
    add('SCOPE_BOUNDARY','category',c.id,soft?'counterexample':special?'boundary':c.legacy_qcode?'typical':'pending',
      ['范围边界',...(soft?['柔性主体候选']:[]),...(special?['部件或例外候选']:[])]);
    if(c.kind==='group') continue;
    const ref=JSON.parse(c.legacy_match??'null');
    add('QCODE_VALIDITY','category',c.id,c.id==='C178'?'counterexample':ref?.relation&&ref.relation!=='exact'?
      'boundary':c.legacy_qcode?'typical':'pending',['Q 映射',...(ref?.relation?[ref.relation]:[]),...(c.id==='C178'?['原稿冲突']:[])]);
  }
  for(const a of assets) add('SCOPE_BOUNDARY','asset',a.id,a.stage==='prototype'?'pending':a.traits?'typical':'boundary',
    ['范围边界','实物记录']);
  if(byId.has('ruler_triangular_scale')) add('QCODE_VALIDITY','asset','ruler_triangular_scale','counterexample',
    ['Q 映射','原稿冲突'],undefined,null,true);
  for(const s of rows(db,'SELECT * FROM spec_versions ORDER BY asset_id,version')) {
    const a=byId.get(s.asset_id), parsed=parseSpec(s.markdown), body=Buffer.from(s.markdown).toString('utf8');
    const stratum=parsed.errors.length||/流体|裁切|切碎|切丁|切片|切丝|磨碎|压榨|撕裂|形变/.test(body)?'counterexample':
      /可拆|关节|弹簧|密封|铰链/.test(body)?'boundary':a.primary_category_id?'typical':'pending';
    add('SPEC_QA','spec',s.asset_id+'@'+s.version,stratum,['规格质量',...parsed.errors,'版本哈希'],
      ['asset:'+s.asset_id]);
  }
  const candidatePairs=duplicates(db);
  for(const p of candidatePairs) {
    add('ASSET_DEDUP_VARIANT','asset',p.left_id+'/'+p.right_id,p.hard?'counterexample':'boundary',
      ['跨类去重',p.reasons],[p.left_id,p.right_id].map(id=>'asset:'+id),p);
  }
  const observed=new Set(candidatePairs.map(p=>p.left_id+'/'+p.right_id));
  for(let i=0;i<assets.length;i++) {
    for(const offset of [1,13,51]) {
      const a=assets[i], b=assets[i+offset];
      if(!b || observed.has(a.id+'/'+b.id)) continue;
      const sameType=a.legacy_leaf_id===b.legacy_leaf_id;
      const tier=a.stage==='prototype'||b.stage==='prototype'?'pending':sameType?'counterexample':'typical';
      add('ASSET_DEDUP_VARIANT','asset',a.id+'/'+b.id,tier,
        ['对照样本',sameType?'历史同类':'历史跨类'],[a.id,b.id].map(id=>'asset:'+id),
        {left_id:a.id,right_id:b.id,reasons:'按固定间距构造的真实记录对照'});
    }
  }
  return pool;
}
export function selectCases(pool) {
  const chosen=[], used=new Set();
  const rank=c=>hash(seed+'\0'+c.case_id);
  for(const [task,...amounts] of quotas) {
    const entries=pool.filter(c=>c.task_type===task)
      .sort((a,b)=>Number(b.priority)-Number(a.priority)||rank(a).localeCompare(rank(b)));
    let offset=0;
    for(const [i,split] of ['definition','calibration','holdout'].entries()) {
      for(let j=0;j<amounts[i];j++) {
        const tier=strata[offset++%strata.length];
        const eligible=entries.filter(c=>c.keys.every(k=>!used.has(k)));
        const c=eligible.find(x=>x.stratum===tier)??eligible[0];
        check(c,'候选池不足 '+task);
        c.keys.forEach(k=>used.add(k));
        chosen.push({...c,split,requested_stratum:tier});
      }
    }
  }
  for(const id of focus.keys()) check(chosen.some(c=>c.subject_id===id),'必审种子未抽中 '+id);
  for(const [task] of quotas) for(const tier of strata) {
    check(chosen.some(c=>c.task_type===task&&c.stratum===tier),'缺少风险分层样本 '+task+' '+tier);
  }
  return chosen;
}
function facts(context) {
  const {approvals,overlaps,...data}=context;
  return {...data,prior_reviews:approvals.map(({id,subject,reviewed_at})=>({id,subject,reviewed_at})),
    q_mappings:data.q_mappings.map(q=>q.origin==='tree_review_candidate'?{...q,evidence_description:null}:q),
    overlaps:overlaps.map(({status,...pair})=>pair)};
}
const schema=new URL('../../data/migrations/audit_ledger.sql',import.meta.url);
export function buildGold(db,ledger,snapshotHash,out) {
  const pool=candidatePool(db);
  const selected=selectCases(pool);
  const build=contextBuilder(db,snapshotHash);
  const cards=selected.map(({keys,compare,priority,...c})=>{
    const contexts=compare?[build('asset',compare.left_id),build('asset',compare.right_id)]:
      [build(c.subject_type,c.subject_id)];
    const evidence=[...new Set(contexts.flatMap(ctx=>[ctx.category.source,
      ...(ctx.asset?['db:asset:'+ctx.asset.id]:[]),
      ...ctx.specs.map(s=>'db:spec:'+s.sha256),...ctx.q_mappings.map(q=>'db:q:'+q.id),
      ...ctx.evidence.map(e=>'db:evidence:'+e.id)]))];
    return {...c,rule_version:ruleVersion,db_snapshot_hash:snapshotHash,questions:questions[c.task_type],
      candidate_actions:actions[c.task_type],evidence_ids:evidence,contexts:contexts.map(facts),
      spec_sha256_if_any:c.subject_type==='spec'?contexts[0].specs.find(s=>s.markdown!==undefined).sha256:null,
      affected_ids:[...new Set(contexts.flatMap(x=>[...x.affected_category_ids,...x.affected_asset_ids]))],
      status:'awaiting_human_label'};
  });
  ledger.exec(readFileSync(schema,'utf8'));
  transaction(ledger,()=>{for(const c of cards) {
    const old=get(ledger,'SELECT snapshot_hash,rule_version FROM audit_cases WHERE case_id=?',c.case_id);
    check(!old||old.snapshot_hash===snapshotHash&&old.rule_version===ruleVersion,'已有不同版本案例，请使用独立账本');
    run(ledger,'INSERT INTO audit_cases VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',
      c.case_id,c.task_type,c.split,snapshotHash,ruleVersion,json(c));
  }});
  const stable=rows(ledger,'SELECT card_json FROM audit_cases ORDER BY case_id').map(r=>JSON.parse(r.card_json));
  const lines=values=>values.map(x=>json(x)).join('\n')+'\n';
  write(join(out,'candidate_pool.jsonl'),lines(pool));
  write(join(out,'cards.jsonl'),lines(stable.filter(c=>c.split!=='holdout')));
  write(join(out,'holdout','cards.jsonl'),lines(stable.filter(c=>c.split==='holdout')));
  const workbench=readFileSync(new URL('../templates/review-workbench.html',import.meta.url),'utf8');
  for(const path of ['cards.html','holdout/cards.html']) write(join(out,path),workbench);
  csv(join(out,'human_queue.csv'),stable.filter(c=>c.split!=='holdout'),
    ['case_id','task_type','split','stratum','questions','status']);
  const distribution=quotas.map(([task_type])=>({task_type,
    ...Object.fromEntries(['definition','calibration','holdout',...strata].map(key=>[key,stable.filter(c=>
      c.task_type===task_type&&(c.split===key||c.stratum===key)).length]))}));
  write(join(out,'sampling.json'),JSON.stringify({seed,snapshot_hash:snapshotHash,pool:pool.length,distribution,
    method:'固定 SHA-256 排序；按任务和组别配额，在轮换风险层内取样；无相同主体键跨组；保留组单独导出'},
    null,2)+'\n');
  return {pool:pool.length,selected:stable.length,distribution};
}
export function importLabels(db,input,policy) {
  const rules=new Set(policy.rules.map(r=>r.id));
  return transaction(db,()=>input.map(entry=>{
    const c=get(db,'SELECT * FROM audit_cases WHERE case_id=?',entry.case_id);
    check(c && typeof entry.reviewer==='string' && entry.reviewer.trim() &&
      ['labeler','adjudicator'].includes(entry.role),'无效案例、审查者或角色');
    const card=JSON.parse(c.card_json);
    const {action,rule_ids,evidence_ids,reason,dispute_kind,target_category_id}=entry.label??{};
    check(actions[c.task_type].includes(action) && Array.isArray(rule_ids)&&rule_ids.length&&rule_ids.every(r=>rules.has(r))&&
      Array.isArray(evidence_ids)&&evidence_ids.length&&evidence_ids.every(e=>card.evidence_ids.includes(e))&&
      typeof reason==='string'&&reason.trim()&&['none','policy','fact'].includes(dispute_kind) &&
      (!['move','merge'].includes(action)||target_category_id),'人工标签的动作、规则、证据、依据或争议类型无效');
    if(target_category_id) check(card.contexts.some(ctx=>[...ctx.path,...ctx.children,...ctx.siblings]
      .some(n=>n.id===target_category_id))||card.affected_ids.includes(target_category_id),'目标类型未在卡片证据中');
    const previous=rows(db,'SELECT * FROM audit_labels WHERE case_id=?',c.case_id);
    const own=previous.find(r=>r.reviewer===entry.reviewer);
    if(own){check(own.role===entry.role&&own.label_json===json(entry.label),'已有标签，不覆盖原记录');return c.case_id;}
    check(!previous.some(r=>r.role==='adjudicator'),'本版本已裁决');
    if(entry.role==='adjudicator') check(previous.filter(r=>r.role==='labeler').length>=2,'裁决需两个独立标签');
    run(db,'INSERT INTO audit_labels(case_id,reviewer,role,label_json) VALUES(?,?,?,?)',
      c.case_id,entry.reviewer,entry.role,json(entry.label));
    return c.case_id;
  }));
}
export function goldExport(db,policy) {
  const cases=rows(db,'SELECT case_id,task_type,split,rule_version,snapshot_hash FROM audit_cases ORDER BY case_id');
  const output=[];
  for (const c of cases) {
    const labels=rows(db,'SELECT reviewer,role,label_json FROM audit_labels WHERE case_id=? ORDER BY reviewer',c.case_id);
    const participants=labels.filter(x=>x.role==='labeler');
    const judgments=participants.map(p=>JSON.parse(p.label_json));
    const needsDual=judgments.some(x=>x.dispute_kind!=='none') || ['QCODE_VALIDITY','ASSET_DEDUP_VARIANT'].includes(c.task_type);
    const signatures=new Set(judgments.map(j=>json([j.action,j.target_category_id??null])));
    const adjudication=labels.filter(x=>x.role==='adjudicator');
    const decision=adjudication.length===1?adjudication[0]:
      signatures.size===1&&(!needsDual||participants.length>=2)?participants[0]:undefined;
    const approved=decision&&policy.approval_status==='approved'&&policy.version===c.rule_version;
    output.push({...c,labels:labels.length,policy_approval:approved?policy.approval:null,
      status:approved?'human_approved':decision?'policy_approval_pending':
      signatures.size>1?'contested':'awaiting_labels',label:approved?JSON.parse(decision.label_json):null});
  }
  return output;
}
