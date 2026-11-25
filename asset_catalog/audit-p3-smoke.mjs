import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {GoogleGenAI} from '@google/genai';
import {check,hash,open,get,rows} from './src/legacy.mjs';
import {contextBuilder} from './src/audit-baseline.mjs';
import {prepareP2Ledger,frozenInput,evaluateP2} from './src/audit-p2.mjs';
import {runAudit} from './src/audit-runner.mjs';
import {checkServiceAccount,smokeModel,validateVertexOpinion,vertexClient,vertexOpinionProvider} from './src/vertex-provider.mjs';

const project='project-ms3',location='global',caseId='CATEGORY_SEMANTICS:C021';
const base='asset_catalog/reports/agent-review/';
const target=resolve(process.argv[2]??base+'p3-real-api-smoke/private');
const home=resolve(base+'p3-real-api-smoke/private');
check(target===home||target.startsWith(home+(process.platform==='win32'?'\\':'/')),'Use P3 private output directory');
check(process.env.P3_VERTEX_APPROVED==='yes','Explicit live authorization required');
checkServiceAccount(process.env.GOOGLE_APPLICATION_CREDENTIALS,process.cwd(),project);
check(!existsSync(target),'Use a fresh output directory');
mkdirSync(target,{recursive:true});
const put=(name,obj)=>writeFileSync(join(target,name),JSON.stringify(obj,null,2)+'\n',{flag:'wx'});
const paths=['asset_catalog/data/catalog.sqlite',base+'p1/review.sqlite',base+'p0/catalog.sqlite'];
const fingerprint=()=>{
  const specs=open(paths[0],{readOnly:true});
  try {
    return [...paths.map(path=>hash(readFileSync(path))),hash(JSON.stringify(rows(specs,'SELECT asset_id,version,sha256 FROM spec_versions ORDER BY asset_id,version')))];
  } finally { specs.close(); }
};
const before=fingerprint();
const client=new GoogleGenAI({vertexai:true,project,location,apiVersion:'v1',
  httpOptions:{baseUrl:'https://aiplatform.googleapis.com',timeout:30000,retryOptions:{attempts:1}}});
const available=Number(process.env.P3_VERTEX_REMAINING_REQUESTS??12);
check(Number.isInteger(available)&&available>=1&&available<=12,'Invalid remaining Vertex request budget');
const vertex=vertexClient(client,{limit:available});
const status={provider:'vertex-ai',project,location,model:smokeModel,prompt_version:'p3-vertex-v3',
  case_id:caseId,requests:vertex.requests,stages:{}};
let db,snapshot,history,input;
try {
  const priorName=process.env.P3_VERIFIED_PREFLIGHT;
  if(priorName){
    check(/^[a-zA-Z0-9_-]+$/.test(priorName),'Invalid preflight run name');
    const prior=JSON.parse(readFileSync(join(home,priorName,'run_manifest.json'),'utf8'));
    check(prior.project===project&&prior.location===location&&prior.model===smokeModel&&
      prior.stages.text?.summary==='VERTEX_OK'&&prior.stages.json?.status==='ok','Prior connectivity evidence invalid');
    status.stages={text:prior.stages.text,json:prior.stages.json,preflight_reused:priorName};
  }else{
  const plain=await vertex.generate('Reply with VERTEX_OK only.','connectivity-text');
  status.stages.text={summary:plain.raw.slice(0,120),usage:plain.usage};
  const structured=await vertex.generate('Return status ok.','connectivity-json',{type:'OBJECT',
    required:['status'],properties:{status:{type:'STRING',enum:['ok']}}});
  check(JSON.parse(structured.raw).status==='ok','Structured connectivity probe failed');
  status.stages.json={status:'ok',usage:structured.usage};
  }
  history=open(paths[1],{readOnly:true});
  snapshot=open(paths[2],{readOnly:true});
  const dbfile=join(target,'development.sqlite');
  prepareP2Ledger(history,dbfile,'development');
  db=open(dbfile);
  const context=contextBuilder(snapshot,before[2])('category','C021');
  check(get(db,'SELECT split FROM audit_cases WHERE case_id=?',caseId)?.split!=='holdout','Not a development case');
  const id='db:category:C021';
  check(context.category.name==='笔','Unexpected category identity');
  const statement='SQLite 中 C021 的名称是笔。';
  const evidence=[{id,document_id:before[2]+':C021',locator:'category_nodes.id=C021',
    url:'urn:asset-catalog:sqlite:category:C021',retrieval_status:'retrieved',retrieved_at:context.retrieved_at,
    source_kind:'sqlite_snapshot',support:[{fact_id:'catalog-title',statement,reviewer:'local deterministic query',
      locator:'category_nodes.name',excerpt:context.category.name,status:'supported'}]}];
  input=frozenInput(db,caseId,evidence);
  check(input.binding.snapshot_hash===before[2],'Case snapshot mismatch');
  status.binding=input.binding;
  const rules=['C021 笔保留为文具下导航。','滚珠出墨笔共用类型；实物结构优先区分款式。',
    '找不到精确 Q 时，上位 Q 要核实并标注；当前运行不做交付映射。',
    '笔盖随母资产计数，可提供独立刚体。'];
  const projection=({binding,policy})=>({
    binding,question:'C021「笔」应否保留为导航，并指出仍待查证的子类边界？',
    category:{id:context.category.id,name:context.category.name},path:context.path.map(x=>x.name),
    children:context.children.map(x=>[x.id,x.name,x.legacy_qcode]),
    assets:context.related_assets.map(x=>[x.id,x.title]).slice(0,8),
    specs:context.specs.map(x=>[x.asset_id,x.version,x.sha256]).slice(0,4),
    historical_q:context.q_mappings.map(q=>[q.qcode,q.origin,q.relation]).slice(0,5),
    approved_business_rules:rules,rule_status:policy.approval_status,
    rule_ids:policy.rules.map(r=>r.id),allowed_actions:policy.allowed_actions,
    citation:{id,fact_id:'catalog-title',statement},note:'其他实物、Q 或 Spec 的真实性未通过本案例证据单独核验。'
  });
  put('model-context.json',projection(input));
  const validate=value=>validateVertexOpinion(value,input,targetId=>Boolean(get(snapshot,'SELECT 1 FROM category_nodes WHERE id=?',targetId)));
  const provider=vertexOpinionProvider(vertex,projection);
  const cfg={input,models:{reviewer:smokeModel},promptVersion:status.prompt_version,
    parameters:{max_output_tokens:1024,timeout_ms:30000,temperature:0,thinking_level:'MINIMAL'},
    providerId:status.provider,provider,validateResult:validate,toolRefs:[id]};
  const single=priorName?null:await runAudit(db,{...cfg,mode:'single',runId:'p3-vertex-single'});
  if(single){put('single.json',single);status.stages.single={decision:single.result.decision};}
  const dual=await runAudit(db,{...cfg,mode:'dual',runId:'p3-vertex-dual'});
  const independent=rows(db,"SELECT role,request FROM p2_calls WHERE run_id='p3-vertex-dual' AND role IN ('reviewer','skeptic')");
  check(independent.length>=2&&independent.every(r=>JSON.parse(r.request).previous.length===0),'Independent role input changed');
  put('dual.json',dual);status.stages.dual={decision:dual.result.decision,conflict:dual.result.conflict};
  if(!single){
    put('single.json',{result:dual.opinions[0],opinions:[dual.opinions[0]],execution:'dual_reviewer_checkpoint'});
    status.stages.single={decision:dual.opinions[0].decision,execution:'dual_reviewer_checkpoint'};
  }
  const evaluation=evaluateP2([{case_id:caseId,task_type:input.binding.task_type,binding:input.binding,
    evidence,label:null,valid_targets:context.children.map(c=>c.id)}],[dual.result]);
  put('evaluation.json',{...evaluation,input_cases:1,completed_cases:1,
    valid_structured_opinions:(single?.opinions.length??0)+dual.opinions.length,
    rejected_output_attempts:get(db,'SELECT count(*) n FROM p2_calls WHERE error IS NOT NULL').n});
}catch(error){
  status.stop_reason=/^Provider HTTP \d+$/.test(error.message)?error.message:error.message==='Vertex transport or authentication error'?
    error.message:'Execution stopped: '+String(error.message).slice(0,160);
  process.exitCode=1;
}finally{
  db?.close();snapshot?.close();history?.close();
  status.data_unchanged=JSON.stringify(fingerprint())===JSON.stringify(before);
  check(status.data_unchanged,'Source artifact changed');
  status.requests_sent=vertex.requests.length;
  status.successful_requests=vertex.requests.filter(x=>x.status==='success').length;
  put('run_manifest.json',status);
  console.log(JSON.stringify(status));
}
