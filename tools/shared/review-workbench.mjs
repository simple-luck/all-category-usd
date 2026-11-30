import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {check,hash,json,rows,get,run,transaction} from './legacy.mjs';
import {actions} from './audit-gold.mjs';
import {contextBuilder} from './audit-baseline.mjs';
import {parseSpec} from './policy.mjs';
import {extractSpecFeatures} from './spec-review-features.mjs';
import {policyCards} from './policy-cards.mjs';
import {loadPolicyManifest,freezeCase} from './audit-contract.mjs';

const read=(name)=>readFileSync(new URL('../../'+name,import.meta.url),'utf8');
export const VERSION='draft-20261123-p1.1';
const penStudy=JSON.parse(read('data/reviews/pen-identity-study.json'));
const usesDraftEvidence=type=>['CATEGORY_SEMANTICS','ASSET_DEDUP_VARIANT','SPEC_QA'].includes(type);
const tasks={
  CATEGORY_SEMANTICS:['分类',['TAX-01','TAX-02'],'决定这个名称应在目录中承担什么角色，避免同一种物品被重复派工。'],
  SCOPE_BOUNDARY:['范围',['SCOPE-01','SCOPE-02','SCOPE-03'],'分别判断范围、资产身份与计数，内部的可动刚体另作判断。'],
  QCODE_VALIDITY:['Q 映射',['Q-01','Q-02'],'确认编号代表的对象及适用边界，以便日后正确分组交付。'],
  ASSET_DEDUP_VARIANT:['去重',['IDENT-01'],'判断两条记录是否指向同款，或确有可建模的差异。'],
  SPEC_QA:['Spec',['SPEC-01','GATE-01'],'检查当前版本能否让建模人员实现几何、部件与交互。']
};
const scopeOptions={project_scope:['in_scope','out_of_scope','pending'],
  asset_identity:['standalone','component','set_member','pending'],separately_counted:['yes','no','pending'],
  component_rigid_body:['yes','no','depends_on_spec']};
const oldScope={asset_identity:'pending',separately_counted:'pending',component_rigid_body:'depends_on_spec'};
const parse=(s)=>JSON.parse(s??'null');
const safeUrl=(url)=>{try {return ['https:','http:'].includes(new URL(url).protocol)?url:null;} catch{return null;}};
const title=c=>c.asset?.title??c.category.name;
const path=c=>c.path.map(n=>n.name).join(' / ');
function matches(secret,value) {
  if(!secret||!value)return false;
  const a=Buffer.from(secret),b=Buffer.from(value);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function workbook(ledger,snapshot,digest,{legacyHoldout=false}={}) {
  check(get(ledger,"SELECT name FROM sqlite_schema WHERE name='audit_cases'")&&
    !get(ledger,"SELECT name FROM sqlite_schema WHERE name='category_nodes'"),'请使用独立审核账本');
  const manifest=parse(read('data/reviews/p1-1-case-overlays.json'));
  if(legacyHoldout)manifest.holdout=parse(read('data/reports/agent-review/p1/holdout/p1-1-case-overlays.json'));
  const cases=new Map();
  const build=contextBuilder(snapshot,digest);
  for(const row of rows(ledger,'SELECT card_json FROM audit_cases '+(legacyHoldout?'':"WHERE split<>'holdout'")+' ORDER BY rowid')) {
    const c=parse(row.card_json);
    check(c.db_snapshot_hash===digest,'卡片与快照 SHA-256 不一致');
    const replacement=manifest[c.split]?.[c.case_id];
    if(!replacement){cases.set(c.case_id,c); continue;}
    const [a,b,why]=replacement;
    const contexts=[build('asset',a),build('asset',b)];
    cases.set('P1.1:'+a+'/'+b,{...c,case_id:'P1.1:'+a+'/'+b,original_case_id:c.case_id,
      subject_id:a+'/'+b,stratum:'boundary',contexts,reason:why,evidence_ids:contexts.flatMap(x=>
        ['db:asset:'+x.asset.id,...x.evidence.map(e=>'db:evidence:'+e.id),...x.specs.map(s=>'db:spec:'+s.sha256)]),
      affected_ids:[...new Set(contexts.flatMap(x=>[...x.affected_category_ids,...x.affected_asset_ids]))]});
  }
  return cases;
}
function specFacts(markdown) {
  const body=markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/,'');
  const sections=[];
  let heading='概述';
  for(const section of body.split(/\r?\n/)) {
    const match=/^#{1,6}\s+(.+?)\s*$/.exec(section);
    if(match){heading=match[1];continue;}
    if(section.trim())sections.push({id:'p'+(sections.length+1),heading,text:section.trim()});
  }
  return sections;
}
function latest(ledger,id,reviewer) {
  return get(ledger,'SELECT * FROM audit_workbench_events WHERE case_id=? AND reviewer=? ORDER BY revision DESC LIMIT 1',id,reviewer);
}
function saved(ledger,c,reviewer) {
  const r=latest(ledger,c.case_id,reviewer);
  if(r)return {...r,payload:parse(r.payload_json),payload_json:undefined};
  if(c.original_case_id)return null;
  const old=get(ledger,'SELECT label_json,created_at FROM audit_labels WHERE case_id=? AND reviewer=?',c.case_id,reviewer);
  if(!old)return null;
  const p=parse(old.label_json);
  return {revision:0,status:'draft',legacy:true,created_at:old.created_at,payload:{...p,
    ...(c.task_type==='SCOPE_BOUNDARY'?{...oldScope,project_scope:p.action}:{} )}};
}
function presentation(c,db,external) {
  const task=tasks[c.task_type];
  const root=c.contexts[0];
  const topic=c.task_type==='CATEGORY_SEMANTICS'?penStudy.topics[root.category.id]:null;
  const studyRefs=(topic?.designs??[]).map(key=>{
    const [title,fact,url]=penStudy.designs[key];
    return {id:'pen-study:'+key,title,fact,url,status:'已查原厂资料 · 待人工判断'};
  });
  const sources=[], fallbackLabel=new Map();
  for(const x of c.contexts) {
    fallbackLabel.set(x.category.source,'库内分类 · '+x.category.name);
    if(x.asset)fallbackLabel.set('db:asset:'+x.asset.id,'库内资产 · '+x.asset.title);
    for(const e of x.evidence) {
      const id='db:evidence:'+e.id;
      sources.push({id,title:(e.model||x.asset?.title||'关联实物')+' · 原始资料',url:safeUrl(e.url),
        note:e.locator??'',status:e.verified?'账本记录已核验':'库内引用，仍需核对'});
    }
    for(const s of x.specs)fallbackLabel.set('db:spec:'+s.sha256,'库内规格 · '+s.asset_id+' 版本 '+s.version);
    for(const q of x.q_mappings)fallbackLabel.set('db:q:'+q.id,'库内 Q 记录 · '+(q.qcode??'无编号'));
  }
  const observed=new Set(sources.map(s=>s.id));
  for(const id of c.evidence_ids.filter(id=>!observed.has(id))) {
    sources.push({id,title:fallbackLabel.get(id)??'库内记录',status:'快照事实'});
  }
  let spec=null;
  if(c.task_type==='SPEC_QA'){
    const s=c.contexts[0].specs.find(s=>s.sha256===c.spec_sha256_if_any);
    if(s) {
      const sections=specFacts(s.markdown), grouped={};
      for(const [name,re] of Object.entries({外观:/外观|壳|形|表面/,尺寸:/\d\s*(?:mm|cm|毫米|厘米|度)/i,材质:/钢|塑料|木|玻璃|铝|硅胶|材质/,活动部件:/铰|转动|滑动|可拆|可移动|拔出/,交互:/交互|抓取|按压|放置|开启/,关键约束:/约束|限位|不能|避免/})){
        grouped[name]=sections.filter(p=>re.test(p.heading+' '+p.text)).slice(0,3).map(p=>p.id);
      }
      spec={version:s.version,sha:s.sha256,sections,grouped,errors:parseSpec(Buffer.from(s.markdown,'utf8')).errors};
    }
  }
  const options=new Map();
  for(const x of c.contexts)for(const p of x.q_mappings) {
    if(!p.qcode)continue;
    const q=external.get(p.qcode);
    const origin=({legacy_spec:'原稿 Q',legacy_node:'旧目录 Q',legacy_reference:'旧参考 Q',tree_review_candidate:'待核候选 Q',delivery:'交付映射'})[p.origin]??p.origin;
    const prev=options.get(p.qcode);
    const entry=prev??{code:p.qcode,origins:[],label:q?.label??p.evidence_label??'待外部查证',
      description:q?.description??'尚未记录外部实体描述',url:'https://www.wikidata.org/wiki/'+p.qcode,
      proof:q?'曾打开实体页 · '+q.retrieved_at+' · 当前待复核':'暂无本工作台外部核验记录'};
    const tag=origin+(p.origin==='delivery'?(p.verification==='verified'&&p.review_id?' · 原审批已核准':' · 待审'):'');
    if(!entry.origins.includes(tag))entry.origins.push(tag);
    options.set(p.qcode,entry);
  }
  const contexts=c.contexts.map(x=>{
    const specRow=x.asset&&(c.task_type==='SPEC_QA'
      ? get(db,'SELECT markdown,version,sha256 FROM spec_versions WHERE asset_id=? AND sha256=?',x.asset.id,c.spec_sha256_if_any)
      : get(db,'SELECT markdown,version,sha256 FROM spec_versions WHERE asset_id=? ORDER BY version DESC LIMIT 1',x.asset.id));
    const raw=typeof x.asset?.original==='string'?parse(x.asset.original):x.asset?.original;
    const markdown=specRow&&Buffer.from(specRow.markdown).toString('utf8');
    const notes=markdown?specFacts(markdown).filter(p=>/结构|外形|材质|机构|交互|尺寸/.test(p.heading+' '+p.text)).slice(0,4):[];
    const comparison=markdown&&usesDraftEvidence(c.task_type)
      ? {...extractSpecFeatures(markdown,x.evidence),version:specRow.version,spec_sha256:specRow.sha256}:null;
    return {title:title(x),path:path(x),notes,feature:raw?.feature??null,
      materials:x.asset?.traits??null,asset_id:x.asset?.id??null,comparison,
      definition:x.category.definition_in??'此分类未登记明确的收录定义。'};
  });
  const ids=new Set(c.contexts.flatMap(x=>x.children.slice(0,6).map(n=>n.id)));
  const subjects=new Set(c.contexts.map(x=>x.category.id));
  const overlapping=rows(db,'SELECT left_id,right_id,signal FROM taxonomy_revision_overlaps')
    .filter(x=>subjects.has(x.left_id)||subjects.has(x.right_id));
  for(const p of overlapping)ids.add(subjects.has(p.left_id)?p.right_id:p.left_id);
  const related=[...ids].slice(0,9).map(id=>get(db,'SELECT id,name,kind FROM category_nodes WHERE id=?',id)).filter(Boolean);
  let taxonomy=null;
  if(c.task_type==='CATEGORY_SEMANTICS'){
    const compareIds=topic?.compare??related.filter(x=>!root.children.some(child=>child.id===x.id)).map(x=>x.id);
    taxonomy={
      definition:topic?.definition??contexts[0].definition,
      definitionSource:topic?'实物证据草案，待人工复核':'数据库快照',
      parent:root.path.at(-2)?.name??null,
      children:root.children.slice(0,7).map(child=>child.name),
      childCount:root.children.length,
      overlaps:compareIds.map(id=>get(db,'SELECT name FROM category_nodes WHERE id=?',id)?.name).filter(Boolean),
      designs:studyRefs.length?studyRefs:root.related_assets.slice(0,3).map(a=>({
        title:a.title,fact:a.differentiator??'快照中的关联资产',url:safeUrl(root.evidence.find(e=>e.asset_id===a.id)?.url)
      })),
      impact:{nodes:root.affected_category_ids.length,assets:root.affected_asset_ids.length,specs:root.specs.length},
    };
  }
  return {task:task[0],rule_ids:task[1],why:c.reason??task[2],
    question:taxonomy?'这个名称应当做实物类型、目录、款式还是搜索属性？':c.questions,
    contexts,sources:[...studyRefs,...sources],spec,taxonomy,options:[...options.values()],
    actions:c.candidate_actions,scopeOptions,subject:root.category.id,
    evidence_draft_version:usesDraftEvidence(c.task_type)?penStudy.version:null};
}
function validate(c,input,db,availableEvidence) {
  const {status,payload:p}=input;
  check(['draft','submitted','needs_evidence','finalized'].includes(status)&&p&&typeof p==='object','保存状态无效');
  check(typeof p.reason==='string'&&p.reason.length<=12000,'理由格式无效');
  check(!p.additional_evidence_url||safeUrl(p.additional_evidence_url),'补充证据链接须为 HTTP 或 HTTPS');
  check(Array.isArray(p.evidence_ids)&&p.evidence_ids.every(e=>availableEvidence.has(e)),'选择的依据不在此卡片');
  if(status==='draft')return;
  check(p.reason.trim(),'请填写理由或待查证问题');
  const type=c.task_type;
  if(status==='needs_evidence'){check(p.action===(type==='ASSET_DEDUP_VARIANT'?'uncertain':'pending'),'待查证结论必须使用待定动作');return;}
  check(actions[type].includes(p.action)&&p.evidence_ids.length>0,'请填写结论并选择至少一条依据');
  if(type==='CATEGORY_SEMANTICS'&&p.placement_kind!==undefined){
    check(p.action==='subtype'&&['variant','attribute'].includes(p.placement_kind),'请选择有效的细化方式');
  }
  if(type==='CATEGORY_SEMANTICS'&&(['move','merge'].includes(p.action)||p.action==='subtype'&&p.placement_kind)){
    const target=get(db,'SELECT id,kind,status,parent_id FROM category_nodes WHERE id=?',p.target_category_id??'');
    check(target&&!['excluded','deprecated'].includes(target.status)&&
      !c.affected_ids.includes(target.id),'请选择真实、有效且不属于当前子树的目标类别');
  }
  if(type==='SCOPE_BOUNDARY'){
    check(Object.entries(scopeOptions).every(([k,allowed])=>allowed.includes(p[k]))&&p.action===p.project_scope,
      '请分别填写范围、资产身份、计数与刚体需求');
    check(!(p.separately_counted==='yes'&&['component','pending'].includes(p.asset_identity))&&
      !(p.separately_counted==='yes'&&p.project_scope!=='in_scope'),'独立计数需要明确的纳入范围和完整对象');
  }
  if(type==='QCODE_VALIDITY'&&!['pending','invalid'].includes(p.action)){
    check(/^Q[1-9]\d*$/.test(p.qcode??'') && c.contexts.some(x=>x.q_mappings.some(q=>q.qcode===p.qcode)),
      '请选择卡片中的编号；新证据先记待查证');
  }
  if(type==='ASSET_DEDUP_VARIANT'&&p.action==='same')check(c.contexts.some(x=>x.asset?.id===p.canonical_asset_id),'请选择保留的主资产');
  if(type==='SPEC_QA'&&p.paragraph_id) {
    const s=c.contexts[0].specs.find(x=>x.sha256===c.spec_sha256_if_any);
    check(s&&specFacts(s.markdown).some(x=>x.id===p.paragraph_id),'请选择本规格版本的段落');
  }
}
export function workbenchServer({ledger,snapshot,digest,holdoutKey='',policyOwnerKey=''}) {
  if(get(ledger,"SELECT name FROM sqlite_schema WHERE name='p2_partition'")){
    const meta=get(ledger,'SELECT partition,lane FROM p2_partition WHERE id=1');
    check(meta?.partition==='development'&&meta.lane==='review'&&!holdoutKey,'Workbench requires development review ledger');
  }
  const cases=workbook(ledger,snapshot,digest,{legacyHoldout:Boolean(holdoutKey)});
  ledger.exec(read('data/migrations/audit_workbench.sql'));
  const policies=policyCards(ledger), {manifest:activePolicy}=loadPolicyManifest();
  const external=new Map(parse(read('data/reports/agent-review/p1/wikidata-evidence.json')).map(x=>[x.qcode,x]));
  const response=(res,status,data,type='application/json; charset=utf-8')=>{
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});
    res.end(type.startsWith('application/json')?json(data):data);
  };
  const ui=new Map([['/','tools/templates/review-workbench.html'],['/app.js','tools/templates/review-workbench.js'],['/app.css','tools/templates/review-workbench.css']]);
  return createServer(async(req,res)=>{
    try {
      check(/^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host??''),'服务仅接受本机地址');
      const url=new URL(req.url,'http://127.0.0.1');
      if(ui.has(url.pathname)&&req.method==='GET')return response(res,200,read(ui.get(url.pathname)),
        url.pathname==='/'?'text/html; charset=utf-8':url.pathname.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');
      if(req.method==='POST')check(req.headers.origin==='http://'+req.headers.host&&
        req.headers['content-type']?.startsWith('application/json'),'只接受本工作台页面的 JSON 保存请求');
      const reviewer=decodeURIComponent(req.headers['x-reviewer']??'').trim();
      check(reviewer.length>0&&reviewer.length<=80,'请输入审核人标识');
      const blind=matches(holdoutKey,req.headers['x-holdout-key']);
      const allowed=c=>c&&(c.split!=='holdout'||blind);
      const id=url.searchParams.get('id');
      const c=cases.get(id);
      const view=blind?'holdout':'development';
      if(url.pathname==='/api/policies'){
        if(req.method==='GET')return response(res,200,policies.list());
        if(req.method==='POST'){
          let buffer='';
          for await(const chunk of req){buffer+=chunk;check(buffer.length<=24000,'请求过大');}
          return response(res,200,policies.save(parse(buffer),reviewer,matches(policyOwnerKey,req.headers['x-policy-owner-key'])));
        }
      }
      if (req.method==='GET'&&url.pathname==='/api/list') {
        const historical=new Set(rows(ledger,'SELECT case_id FROM audit_labels WHERE reviewer=?',reviewer).map(x=>x.case_id));
        const all=rows(ledger,`SELECT e.case_id,e.reviewer,e.status,e.payload_json FROM audit_workbench_events e
          WHERE e.revision=(SELECT max(v.revision) FROM audit_workbench_events v WHERE v.case_id=e.case_id AND v.reviewer=e.reviewer)`);
        const items=[...cases.values()].filter(allowed).map(x=>{
          const related=all.filter(e=>e.case_id===x.case_id);
          const own=related.find(e=>e.reviewer===reviewer);
          const choices=related.filter(e=>['submitted','finalized'].includes(e.status)).map(e=>{const p=parse(e.payload_json);return json([p.action,p.target_category_id,p.placement_kind,p.asset_identity,p.separately_counted,p.component_rigid_body,p.qcode,p.canonical_asset_id]);});
          return {id:x.case_id,title:x.contexts.map(title).join(' / '),type:x.task_type,split:x.split,risk:x.stratum,
            path:path(x.contexts[0]),status:own?.status??(!x.original_case_id&&historical.has(x.case_id)?'draft':'unreviewed'),
            dispute:new Set(choices).size>1};
        });
        return response(res,200,{items,version:VERSION,active_policy:activePolicy.policy_version,snapshot:digest.slice(0,12),blind,
          last:get(ledger,'SELECT case_id FROM audit_workbench_progress WHERE reviewer=? AND view=?',reviewer,view)?.case_id});
      }
      if(req.method==='GET'&&url.pathname==='/api/targets'){
        const text=(url.searchParams.get('q')??'').trim().slice(0,60);
        const terms='%'+text.replaceAll('!','!!').replaceAll('%','!%').replaceAll('_','!_')+'%';
        return response(res,200,text?rows(snapshot,`SELECT n.id,n.name,n.kind,p.name AS parent
          FROM category_nodes n LEFT JOIN category_nodes p ON p.id=n.parent_id
          WHERE n.status NOT IN ('excluded','deprecated') AND
          (n.name LIKE ? ESCAPE '!' OR n.id=? COLLATE NOCASE) ORDER BY n.name LIMIT 24`,terms,text):[]);
      }
      if(req.method==='GET'&&url.pathname==='/api/export'){
        const data=rows(ledger,'SELECT * FROM audit_workbench_events WHERE reviewer=? ORDER BY id',reviewer)
          .filter(e=>allowed(cases.get(e.case_id))).map(({payload_json,...e})=>({...e,payload:parse(payload_json)}));
        const current=new Map(data.map(e=>[e.case_id,e]));
        return response(res,200,{reviewer,version:VERSION,policy_status:'draft_pending_human_approval',
          exported_at:new Date().toISOString(),events:data,gold_candidates:[...current.values()]
            .filter(e=>e.status==='finalized').map(e=>({...e,gold_status:'pending_policy_and_calibration'}))});
      }
      if(!allowed(c))return response(res,404,{error:'案例不存在或当前未开放'});
      if(req.method==='GET'&&url.pathname==='/api/case')return response(res,200,
        {...presentation(c,snapshot,external),saved:saved(ledger,c,reviewer)});
      if(req.method==='GET'&&url.pathname==='/api/details')return response(res,200,c);
      if(req.method==='GET'&&url.pathname==='/api/agent'){
        if(c.split==='holdout')return response(res,403,{error:'保留案例不展示 Agent 意见'});
        if(!['submitted','finalized'].includes(saved(ledger,c,reviewer)?.status))return response(res,403,{error:'提交独立初判后才可查看'});
        return response(res,200,rows(ledger,`SELECT role,run_version,opinion_json FROM audit_opinions
          WHERE case_id=? AND run_version LIKE 'agent-p1-%' AND role<>'Arbiter' ORDER BY role`,id)
          .map(x=>({...parse(x.opinion_json),role:x.role,run_version:x.run_version})));
      }
      if(req.method==='POST'&&['/api/save','/api/progress'].includes(url.pathname)){
        let buffer='';
        for await(const chunk of req){buffer+=chunk;check(buffer.length<=24000,'请求过大');}
        const body=parse(buffer);
        if(url.pathname==='/api/progress'){
          run(ledger,`INSERT INTO audit_workbench_progress VALUES(?,?,?)
            ON CONFLICT(reviewer,view) DO UPDATE SET case_id=excluded.case_id`,reviewer,view,id);
          return response(res,200,{saved:true});
        }
        const shown=presentation(c,snapshot,external);
        validate(c,body,snapshot,new Set(shown.sources.map(source=>source.id)));
        const record=transaction(ledger,()=>{
          const last=latest(ledger,id,reviewer),prior=last?.revision??0;
          check(prior===body.base_revision,'该案例已被另一窗口更新，请刷新后再保存');
          if(body.status==='finalized')check(['submitted','finalized'].includes(last?.status),'定稿前先提交独立初判');
          const evidence=shown.sources.filter(s=>body.payload.evidence_ids.includes(s.id));
          run(ledger,`INSERT INTO audit_workbench_events(case_id,original_case_id,reviewer,status,revision,rule_version,snapshot_hash,spec_sha256,payload_json)
            VALUES(?,?,?,?,?,?,?,?,?)`,id,c.original_case_id??id,reviewer,body.status,prior+1,VERSION,digest,c.spec_sha256_if_any??null,
          json({...body.payload,rule_ids:tasks[c.task_type][1],evidence_refs:evidence,
            evidence_draft_version:shown.evidence_draft_version,
            binding:freezeCase(c,activePolicy,[...new Map(shown.sources.map(s=>[s.id,s])).values()]),
            comparison_spec_versions:shown.contexts.filter(x=>x.comparison).map(x=>({
              asset_id:x.asset_id,version:x.comparison.version,sha256:x.comparison.spec_sha256
            }))}));
          return saved(ledger,c,reviewer);
        });
        return response(res,200,record);
      }
      response(res,404,{error:'路径不存在'});
    } catch(error){response(res,400,{error:error.message});}
  });
}
