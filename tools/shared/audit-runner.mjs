import {check,get,rows,run,json,transaction} from './legacy.mjs';
import {digest,sha,requireBinding} from './audit-contract.mjs';
import {assertPartition,frozenInput,validateOpinion} from './audit-p2.mjs';

export function openAICompatible({endpoint,apiKey,fetcher=fetch}){
  const url=new URL(endpoint);
  check(url.protocol==='https:'&&apiKey,'An authorized HTTPS provider and API key are required');
  return async ({input,role,previous,model,parameters})=>{
    const response=await fetcher(url,{method:'POST',signal:AbortSignal.timeout(60000),
      headers:{authorization:'Bearer '+apiKey,'content-type':'application/json'},
      body:json({...parameters,model,response_format:{type:'json_object'},messages:[
        {role:'system',content:'You are the '+role+'. Return one JSON object with decision, rationale, policy_rule, risk, facts [{id,statement,evidence_ids}], target_id if needed, unresolved_questions and counterexamples. Cite only provided evidence. Separate fact and policy; abstain when needed.'},
        {role:'user',content:json({input,previous})}
      ]})});
    check(response.ok,'Provider HTTP '+response.status);
    const data=await response.json();
    const raw=data.choices?.[0]?.message?.content;
    check(typeof raw==='string','Provider response lacks content');
    return {raw,structured:JSON.parse(raw),usage:data.usage??null};
  };
}

export async function runAudit(db,{input,mode,runId,models,promptVersion,parameters={},provider,providerId,toolRefs=[],validateResult,resumeFrom}){
  assertPartition(db,'development','review');
  check(['single','dual','triple'].includes(mode)&&typeof runId==='string'&&runId&&
    typeof provider==='function'&&typeof providerId==='string'&&promptVersion&&sha(input.binding.case_hash),
    'Incomplete runner configuration');
  const {case_id}=input.binding;
  const frozen=frozenInput(db,case_id,input.evidence);
  requireBinding(input.binding,frozen.binding);
  check(digest(input.card)===frozen.binding.case_hash,'Case contents changed');
  if (input.card.spec_reference_sha256) {
    check(input.spec_reference && digest(input.spec_reference)===input.card.spec_reference_sha256,'Frozen Spec reference mismatch');
  }
  check(digest(input.policy)===digest(frozen.policy),'Policy context changed');
  async function call(role,previous=[]){
    const model=models[role]??models.reviewer;
    check(typeof model==='string'&&model,'Model is required for '+role);
    const request={input,role,previous,model,parameters,prompt_version:promptVersion,provider_id:providerId,tool_refs:toolRefs,mode};
    const prior=rows(db,'SELECT * FROM p2_calls WHERE run_id=? AND case_id=? AND role=? ORDER BY attempt',runId,case_id,role);
    check(prior.every(row=>digest(JSON.parse(row.request))===digest(request)),'Frozen runner input mismatch');
    const completed=prior.find(row=>row.result!==null&&row.error===null);
    if(completed)return JSON.parse(completed.result).opinion;
    for(let n=1;n<=2;n++){
      const attempt=prior.length+n;
      let output=null;
      try {
        output=await provider(request);
        validateResult?.(output.structured,input);
        const opinion={...validateOpinion(output.structured,input),binding:input.binding,
          case_id,task_type:input.binding.task_type,role,model_id:model,prompt_version:promptVersion,run_id:runId};
        transaction(db,()=>{
          run(db,'INSERT INTO p2_calls(run_id,case_id,role,attempt,request,result) VALUES(?,?,?,?,?,?)',
            runId,case_id,role,attempt,json(request),json({raw:output.raw,usage:output.usage??null,opinion}));
          run(db,'INSERT INTO audit_opinions(case_id,run_version,role,opinion_json) VALUES(?,?,?,?)',
            case_id,runId,'P2:'+role,json(opinion));
        });
        return opinion;
      }catch(error){
        const safe=/^(Provider HTTP \d+|Invalid decision action|Invalid policy rule ID|Unknown evidence ID|Invalid opinion JSON|Unknown opinion field)$/.test(error.message)?error.message:error.name;
        run(db,'INSERT INTO p2_calls VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP)',runId,case_id,role,attempt,json(request),
          output?.raw==null?null:json({raw:output.raw}),safe);
        if(error.noRetry)break;
      }
    }
    throw new Error('Role failed after retry: '+role);
  }
  function savedIndependent(role){
    const row=get(db,'SELECT request,result FROM p2_calls WHERE run_id=? AND case_id=? AND role=? AND error IS NULL AND result IS NOT NULL',
      resumeFrom,case_id,role);
    check(row,'Missing saved independent '+role);
    const previous=JSON.parse(row.request), opinion=JSON.parse(row.result).opinion;
    check(previous.previous.length===0&&previous.provider_id===providerId&&previous.mode==='dual'&&opinion.role===role&&
      opinion.run_id===resumeFrom&&digest(previous.input)===digest(input),'Saved independent input mismatch');
    requireBinding(opinion.binding,input.binding);
    return opinion;
  }
  check(!resumeFrom||(mode==='dual'&&resumeFrom!==runId),'Challenge resume requires separate dual run ID');
  const reviewer=resumeFrom?savedIndependent('reviewer'):await call('reviewer');
  if(mode==='single')return {result:reviewer,opinions:[reviewer]};
  const skeptic=resumeFrom?savedIndependent('skeptic'):await call('skeptic');
  const challenge=await call('challenge',[reviewer,skeptic]);
  const conflict=reviewer.decision!==skeptic.decision||reviewer.target_id!==skeptic.target_id;
  const opinions=[reviewer,skeptic,challenge];
  if(mode==='triple')opinions.push(await call('arbiter',opinions.slice()));
  return {result:{...(mode==='triple'?opinions.at(-1):reviewer),conflict},opinions};
}
