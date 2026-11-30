import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {check,open,get,run,hash} from '../shared/legacy.mjs';
import {contextBuilder} from '../shared/audit-baseline.mjs';
import {frozenInput} from '../shared/audit-p2.mjs';
import {runAudit} from '../shared/audit-runner.mjs';
import {checkServiceAccount,smokeModel,validateVertexOpinion,vertexClient,vertexOpinionProvider} from '../shared/vertex-provider.mjs';

const {values: opts}=parseArgs({options:{
  db:{type:'string'}, sources:{type:'string'}, out:{type:'string'}, live:{type:'boolean'}
}});
check(opts.db && opts.sources && opts.out,'需要 --db --sources --out');
const source=JSON.parse(readFileSync(opts.sources,'utf8'));
check(Array.isArray(source) && source.length>0,'至少需要一个物品类别的来源');
if(opts.live) {
  check(process.env.P3_VERTEX_APPROVED==='yes' && source.length<=2,'实时验证仅限已授权的两个类别');
  checkServiceAccount(process.env.GOOGLE_APPLICATION_CREDENTIALS,process.cwd(),'project-ms3');
}
const snapshot=hash(readFileSync(opts.db));
const db=open(opts.db,{readOnly:true});
const text=value=>typeof value==='string'&&value.trim().length>0;
let cases;
try{
  db.exec('BEGIN');
  const build=contextBuilder(db,snapshot);
  const seen=new Set();
  cases=source.map(item=>{
    check(!seen.has(item.category_id),'重复类别 '+item.category_id);
    seen.add(item.category_id);
    const c=build('category',item.category_id);
    check(Array.isArray(item.references)&&item.references.length,'缺少实物来源 '+item.category_id);
    const ids=new Set();
    const evidence=item.references.map(ref=>{
      check(text(ref.id)&&!ids.has(ref.id)&&text(ref.statement)&&text(ref.locator)&&text(ref.query)&&
        /^\d{4}-\d{2}-\d{2}$/.test(ref.retrieved_on)&&/^https:\/\//.test(ref.url),'来源缺少检索、定位或声明');
      ids.add(ref.id);
      return {id:ref.id,url:ref.url,document_id:ref.id, retrieval_status:'retrieved',retrieved_at:ref.retrieved_on+'T00:00:00Z',
        retrieval_date_precision:'day', query:ref.query,
        support:[{fact_id:ref.id+':fact',statement:ref.statement,status:'supported',locator:ref.locator,excerpt:ref.statement,
          reviewer:'source_research'}]};
    });
    const card={case_id:'SCOPE_BOUNDARY:'+item.category_id,subject_id:item.category_id,task_type:'SCOPE_BOUNDARY',
      split:'definition',db_snapshot_hash:snapshot,contexts:[{category:{id:c.category.id,name:c.category.name,kind:c.category.kind,
        status:c.category.status,definition_in:c.category.definition_in,definition_out:c.category.definition_out},
      children:c.children.slice(0,6), total_children:c.children.length}]};
    return {card,evidence};
  });
}finally{db.close();}
mkdirSync(opts.out);
const write=(name,value)=>writeFileSync(join(opts.out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const ledger=open(join(opts.out,'review.sqlite'));
try{
  ledger.exec(['audit_ledger','audit_p2'].map(name=>readFileSync(new URL('./data/migrations/'+name+'.sql',import.meta.url),'utf8')).join('\n'));
  run(ledger,"INSERT INTO p2_partition VALUES(1,'development','review')");
  const inputs=cases.map(({card,evidence})=>{
    run(ledger,'INSERT INTO audit_cases VALUES(?,?,?,?,?,?)',card.case_id,card.task_type,card.split,snapshot,'source-evidence-v1',JSON.stringify(card));
    return frozenInput(ledger,card.case_id,evidence);
  });
  write('bound-inputs.json',inputs);
  const results=[];
  let vertex;
  if(opts.live) {
    const {GoogleGenAI}=await import('@google/genai');
    vertex=vertexClient(new GoogleGenAI({vertexai:true,project:'project-ms3',location:'global',apiVersion:'v1'}),{limit:2});
  }
  try{
    for(const input of inputs) {
      if(vertex?.requests.length>=2) break;
      const context=input.card.contexts[0];
      const provider=vertex?vertexOpinionProvider(vertex,()=>({
        task_type:input.card.task_type,context,policy_rules:input.policy.rules.map(rule=>rule.id),
        instructions:'省略 target_id。仅判断这些具体实物是否支持类别范围。导航组返回 pending，指出应审的叶类。禁止把示例外推到整组。',
        citation:input.evidence.flatMap(e=>e.support.map(s=>({id:e.id,fact_id:s.fact_id,statement:s.statement,locator:s.locator})))
      })):async()=>({raw:'offline technical check',structured:{
        decision:'pending',rationale:'离线测试验证原厂证据和版本绑定',policy_rule:'unresolved',risk:'unknown',
        facts:input.evidence.slice(0,1).map(e=>({id:e.support[0].fact_id,statement:e.support[0].statement,evidence_ids:[e.id]})),
        counterexamples:[],unresolved_questions:['离线测试不生成范围结论'],disposition:'needs_evidence'
      }});
      try{
        const outcome=await runAudit(ledger,{input,mode:opts.live?'single':'dual',runId:opts.live?'source-evidence-vertex':'source-evidence-mock',
          models:{reviewer:smokeModel},promptVersion:'source-evidence-v1',provider,providerId:opts.live?'vertex':'mock',
          validateResult:(value,ctx)=>validateVertexOpinion(value,ctx)});
        results.push({case_id:input.card.case_id,opinions:outcome.opinions});
      }catch(error){results.push({case_id:input.card.case_id,error:error.message});process.exitCode=1;}
    }
  }finally{
    write('results.json',{source_snapshot_sha256:snapshot,mode:opts.live?'vertex':'mock',requests:vertex?.requests??[],results});
    console.log(JSON.stringify({cases:inputs.length,results:results.length,requests:vertex?.requests.length??0}));
  }
}finally{ledger.close();}

