import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {backup} from 'node:sqlite';
import {GoogleGenAI} from '@google/genai';
import {check,get,hash,open} from './src/legacy.mjs';
import {evaluateP2} from './src/audit-p2.mjs';
import {runAudit} from './src/audit-runner.mjs';
import {checkServiceAccount,smokeModel,validateVertexOpinion,vertexClient,vertexOpinionProvider} from './src/vertex-provider.mjs';

const base='asset_catalog/reports/agent-review/', home=base+'p3-real-api-smoke/private/';
const [sourceName,targetName]=process.argv.slice(2);
check([sourceName,targetName].every(x=>typeof x==='string'&&/^[a-zA-Z0-9_-]+$/.test(x)),'Invalid run names');
const source=join(home,sourceName),target=join(home,targetName);
check(!existsSync(target),'Choose a fresh target');
const max=Number(process.env.P3_VERTEX_REMAINING_REQUESTS);
check(process.env.P3_VERTEX_APPROVED==='yes'&&[1,2].includes(max),'Authorize one or two new requests');
const project='project-ms3',location='global';
checkServiceAccount(process.env.GOOGLE_APPLICATION_CREDENTIALS,process.cwd(),project);
const paths=['asset_catalog/data/catalog.sqlite',base+'p1/review.sqlite',base+'p0/catalog.sqlite'];
const fingerprint=()=>paths.map(path=>hash(readFileSync(path)));
const before=fingerprint();
const sourceDb=open(join(source,'development.sqlite'),{readOnly:true});
const snapshot=open(paths[2],{readOnly:true});
mkdirSync(target,{recursive:true});
const put=(name,value)=>writeFileSync(join(target,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const client=new GoogleGenAI({vertexai:true,project,location,apiVersion:'v1',
  httpOptions:{baseUrl:'https://aiplatform.googleapis.com',timeout:30000,retryOptions:{attempts:1}}});
const vertex=vertexClient(client,{limit:max});
const manifest={project,location,model:smokeModel,case_id:'CATEGORY_SEMANTICS:C021',source_run:sourceName,
  prompt_version:'p3-vertex-v4-challenge',requests:vertex.requests};
let db;
try{
  const row=get(sourceDb,"SELECT request FROM p2_calls WHERE run_id='p3-vertex-dual' AND case_id=? AND role='reviewer' AND error IS NULL",
    manifest.case_id);
  check(row,'Saved C021 review missing');
  const {input}=JSON.parse(row.request);
  check(input.binding.snapshot_hash===before[2],'Snapshot changed');
  const projection=JSON.parse(readFileSync(join(source,'model-context.json'),'utf8'));
  check(JSON.stringify(projection.binding)===JSON.stringify(input.binding),'Saved projection mismatch');
  await backup(sourceDb,resolve(target,'development.sqlite'));
  db=open(join(target,'development.sqlite'));
  const output=await runAudit(db,{input,mode:'dual',resumeFrom:'p3-vertex-dual',runId:'p3-vertex-challenge-v4',
    models:{reviewer:smokeModel},promptVersion:manifest.prompt_version,providerId:'vertex-ai',
    provider:vertexOpinionProvider(vertex,()=>projection),toolRefs:input.evidence.map(e=>e.id),
    validateResult:value=>validateVertexOpinion(value,input,id=>Boolean(get(snapshot,'SELECT 1 FROM category_nodes WHERE id=?',id)))});
  put('dual.json',output);
  const [reviewer,skeptic,challenge]=output.opinions;
  const item={case_id:manifest.case_id,task_type:input.binding.task_type,binding:input.binding,evidence:input.evidence,label:null};
  put('evaluation.json',{reviewer:evaluateP2([item],[reviewer]),skeptic:evaluateP2([item],[skeptic]),
    challenge:evaluateP2([item],[challenge]),aggregate:evaluateP2([item],[output.result]),conflict:output.result.conflict});
  manifest.completed=true;
  manifest.binding=input.binding;
}catch(error){manifest.stop_reason=error.message;process.exitCode=1;}
finally{
  db?.close();snapshot.close();sourceDb.close();
  manifest.data_unchanged=JSON.stringify(before)===JSON.stringify(fingerprint());
  put('run_manifest.json',manifest);
  console.log(JSON.stringify(manifest));
  check(manifest.data_unchanged,'Protected database changed');
}
