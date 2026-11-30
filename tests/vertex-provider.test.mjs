import assert from 'node:assert/strict';
import test from 'node:test';
import {vertexClient,vertexOpinionProvider,smokeModel,validateVertexOpinion} from '../tools/shared/vertex-provider.mjs';
import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

test('Vertex adapter sends bounded structured requests and omits prior answers for first Skeptic',async()=>{
  const calls=[];
  const client={models:{generateContent:async request=>{
    calls.push(request);
    return {text:'{"decision":"pending"}',usageMetadata:{promptTokenCount:10}};
  }}};
  const vertex=vertexClient(client,{limit:2,interval:0});
  const provider=vertexOpinionProvider(vertex,()=>({case_id:'fixture'}));
  await provider({input:{evidence:[{id:'catalog-reference'}],policy:{allowed_actions:['keep'],rules:[{id:'TAX-01'}]}},
    role:'skeptic',previous:[]});
  await provider({input:{},role:'challenge',previous:[{role:'reviewer',decision:'keep',rationale:'fixture'}]});
  assert.equal(calls[0].model,smokeModel);
  assert.equal(calls[0].config.httpOptions.retryOptions.attempts,1);
  assert.equal(calls[0].config.responseMimeType,'application/json');
  const props=calls[0].config.responseSchema.properties;
  assert.deepEqual(props.policy_rule.enum,['TAX-01','unresolved']);
  assert.deepEqual(props.decision.enum,['keep']);
  assert.equal(props.rationale.enum,undefined);
  assert.deepEqual(props.facts.items.properties.evidence_ids.items.enum,['catalog-reference']);
  assert.equal(calls[1].config.responseSchema.properties.policy_rule.enum,undefined);
  assert.equal(calls[1].config.responseSchema.properties.facts.items.properties.evidence_ids.maxItems,0);
  assert.match(calls[0].contents,/"prior":\[\]/);
  assert.match(calls[1].contents,/"decision":"keep"/);
  await assert.rejects(vertex.generate('extra','overflow'),/budget/);
  assert.equal(calls.length,2);
});

const root=import.meta.dirname+'/../data/reports/agent-review/p3-real-api-smoke/private/';
test('offline replay rejects actual invalid Vertex responses and preserves accepted independent opinions',
  {skip:!['vertex-proxy-1','vertex-proxy-2','vertex-proxy-3'].every(name=>existsSync(root+name+'/development.sqlite'))},()=>{
  const replay=(name,role)=>{
    const db=new DatabaseSync(root+name+'/development.sqlite',{readOnly:true});
    try{return db.prepare('SELECT request,result,error FROM p2_calls WHERE role=? AND result IS NOT NULL ORDER BY attempt').all(role).map(row=>({
      input:JSON.parse(row.request).input,output:JSON.parse(JSON.parse(row.result).raw),error:row.error,
      prior:JSON.parse(row.request).previous.length
    }));}finally{db.close();}
  };
  const entries=[['vertex-proxy-1','reviewer',/Unknown evidence ID/],
    ['vertex-proxy-2','reviewer',/Invalid decision action/],['vertex-proxy-3','challenge',/Invalid policy rule ID/]];
  for(const [run,role,message] of entries){
    const rejected=replay(run,role);
    assert.ok(rejected.length);
    for(const r of rejected)assert.throws(()=>validateVertexOpinion(r.output,r.input,id=>id==='C021'),message);
  }
  for(const role of ['reviewer','skeptic']){
    const [r]=replay('vertex-proxy-3',role);
    assert.equal(r.prior,0);
    assert.equal(r.error,null);
    assert.doesNotThrow(()=>validateVertexOpinion(r.output,r.input,id=>id==='C021'));
    assert.throws(()=>validateVertexOpinion({...r.output,human_approved:true},r.input,()=>true),/Unknown opinion field/);
  }
});

test('Vertex error reporting keeps only HTTP status and does not retry permission failures',async()=>{
  const client={models:{generateContent:async()=>{
    const error=new Error('sensitive request details');
    error.status=403;
    throw error;
  }}};
  const vertex=vertexClient(client,{interval:0});
  await assert.rejects(vertex.generate('probe','text'),error=>
    error.message==='Provider HTTP 403'&&error.noRetry===true);
  assert.deepEqual(vertex.requests,[{tag:'text',status:'error',input_bytes:5,code:403,transport_code:null}]);
});
