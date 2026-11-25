import {readFileSync,realpathSync} from 'node:fs';
import {relative,isAbsolute} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {check} from './legacy.mjs';

export function checkServiceAccount(path,workspace,project){
  check(path,'GOOGLE_APPLICATION_CREDENTIALS is required');
  const file=realpathSync(path), rel=relative(realpathSync(workspace),file);
  check(isAbsolute(rel)||rel.startsWith('..\\')||rel.startsWith('../'),'Credentials must reside outside the repository');
  let data;
  try { data=JSON.parse(readFileSync(file,'utf8')); }
  catch { throw new Error('Cannot read Service Account JSON'); }
  check(data.type==='service_account'&&data.project_id===project&&
    data.token_uri==='https://oauth2.googleapis.com/token'&&
    (!data.universe_domain||data.universe_domain==='googleapis.com')&&
    typeof data.client_email==='string'&&data.private_key?.startsWith('-----BEGIN PRIVATE KEY-----'),
  'Invalid Service Account credential or project mismatch');
}

export const smokeModel='gemini-3.1-flash-lite';
const str={type:'STRING'};
const strings={type:'ARRAY',items:str};
export const opinionSchema={type:'OBJECT',required:['decision','rationale','policy_rule','risk','facts','counterexamples','unresolved_questions','disposition'],
  properties:{decision:str,rationale:str,policy_rule:str,target_id:str,risk:{...str,enum:['low','medium','high','unknown']},
    disposition:{...str,enum:['proposal','needs_evidence','needs_policy_decision']},
    counterexamples:strings,unresolved_questions:strings,facts:{type:'ARRAY',items:{type:'OBJECT',
      required:['id','statement','evidence_ids'],properties:{id:str,statement:str,evidence_ids:strings}}}}};

export function validateVertexOpinion(value,input,validTarget=()=>false){
  check(value&&typeof value==='object'&&!Array.isArray(value),'Invalid opinion JSON');
  check(Object.keys(value).every(key=>Object.hasOwn(opinionSchema.properties,key)),'Unknown opinion field');
  check(input.policy.allowed_actions.includes(value.decision),'Invalid decision action');
  check(value.policy_rule==='unresolved'||input.policy.rules.some(rule=>rule.id===value.policy_rule),'Invalid policy rule ID');
  check(['proposal','needs_evidence','needs_policy_decision'].includes(value.disposition),'Invalid disposition');
  const abstention=['pending','uncertain'].includes(value.decision);
  check(value.disposition==='proposal'||abstention,'Pending disposition requires abstention');
  check(value.policy_rule!=='unresolved'||abstention,'Unresolved rule requires abstention');
  check(!Object.hasOwn(value,'target_id')||(typeof value.target_id==='string'&&validTarget(value.target_id)), 'Invalid category ID');
  check(!['move','merge'].includes(value.decision)||value.target_id,'Target required for move or merge');
  const ids=new Set(input.evidence.map(item=>item.id));
  check(Array.isArray(value.facts)&&value.facts.every(f=>f&&Array.isArray(f.evidence_ids)&&
    f.evidence_ids.every(id=>ids.has(id))), 'Unknown evidence ID');
}

export function vertexClient(client,{model=smokeModel,limit=12,interval=1000}={}){
  const requests=[];
  return {requests,async generate(contents,tag,schema){
    check(requests.length<limit,'Vertex request budget exhausted');
    check(Buffer.byteLength(contents,'utf8')<=6000,'Vertex input exceeds local 6000-byte cap');
    if(requests.length)await pause(interval);
    const entry={tag,status:'sent',input_bytes:Buffer.byteLength(contents,'utf8')};
    requests.push(entry);
    try {
      const response=await client.models.generateContent({model,contents,config:{
        maxOutputTokens:1024,temperature:0,thinkingConfig:{thinkingLevel:'MINIMAL'},
        httpOptions:{timeout:30000,retryOptions:{attempts:1}},abortSignal:AbortSignal.timeout(32000),
        ...(schema?{responseMimeType:'application/json',responseSchema:schema}:{})
      }});
      entry.status='success';entry.model_version=response.modelVersion??null;
      entry.usage=response.usageMetadata??null;
      return {raw:response.text??'',usage:entry.usage};
    } catch(error){
      const code=Number(error.status??error.response?.status??error.code);
      entry.status='error';entry.code=Number.isInteger(code)&&code>=400&&code<=599?code:null;
      const diagnostics=[error.code,error.cause?.code,error.cause?.cause?.code,error.name];
      entry.transport_code=diagnostics.find(item=>['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ECONNRESET','ETIMEDOUT',
        'EACCES','EPERM','UND_ERR_CONNECT_TIMEOUT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN',
        'CERT_HAS_EXPIRED','AbortError','TimeoutError'].includes(item))??null;
      const clean=new Error(entry.code?'Provider HTTP '+entry.code:'Vertex transport or authentication error');
      clean.noRetry=[400,401,403,404].includes(entry.code);
      throw clean;
    }
  }};
}

export function vertexOpinionProvider(vertex, projection){
  return async ({input,role,previous})=>{
    const context=projection(input);
    const prior=previous.map(({role,decision,rationale})=>({role,decision,rationale:rationale.slice(0,180)}));
    const ids=input.evidence?.map(x=>x.id)??[];
    const schema=structuredClone(opinionSchema);
    if(ids.length)schema.properties.facts.items.properties.evidence_ids.items={type:'STRING',enum:ids};
    else schema.properties.facts.items.properties.evidence_ids={type:'ARRAY',items:{type:'STRING'},maxItems:0};
    if(input.policy?.allowed_actions?.length)schema.properties.decision={type:'STRING',enum:input.policy.allowed_actions};
    if(input.policy?.rules?.length)schema.properties.policy_rule={type:'STRING',enum:[...input.policy.rules.map(rule=>rule.id),'unresolved']};
    const prompt='审查真实物品分类。引用只能使用 evidence_ids 白名单，类别 ID、规则 ID 和字段名均不能引用。没有合适证据时填空数组。使用 citation 提供的 fact_id 和原句记录此可验证事实；其他推论放入 rationale 或 unresolved_questions。不提交人审批准，不造 Q。事实不足用 pending 和 needs_evidence，政策未定用 pending 和 needs_policy_decision。使用中文，最多三条事实。角色 '+role+'。challenge 仅在两次独立判断后指出具体反例。\n';
    const result=await vertex.generate(prompt+JSON.stringify({context,prior,evidence_ids:ids}),role,schema);
    let structured=null;
    try { structured=JSON.parse(result.raw); } catch {}
    return {...result,structured};
  };
}
