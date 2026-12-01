import {withSpecReference} from '../../b-independent-evaluation/pipeline/spec-reference.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {check,open,get} from '../shared/legacy.mjs';
import {prepareP2Ledger,frozenInput,contamination,createReferenceService,evaluateP2} from '../shared/audit-p2.mjs';
import {openAICompatible,runAudit} from '../shared/audit-runner.mjs';
import {approvedRules} from '../shared/policy-cards.mjs';
import {loadPolicyManifest} from '../shared/audit-contract.mjs';

const [command,...args]=process.argv.slice(2);
const read=path=>JSON.parse(readFileSync(path,'utf8'));
const dbs=[];
const database=(path,readOnly=true)=>{
  check(path,'An explicit database path is required');
  const db=open(path,{readOnly});
  dbs.push(db);
  return db;
};
const pretty=x=>JSON.stringify(x,null,2)+'\n';
try{
  let result;
  if(command==='policy')result=loadPolicyManifest().manifest;
  else if(command==='partition'){
    const [source,dest,partition,lane]=args;
    result={partition,lane:lane??'review',cases:prepareP2Ledger(database(source),dest,partition,lane)};
  }else if(command==='contamination'){
    const [dev,holdout,report]=args;
    const flags=contamination(database(dev),database(holdout));
    writeFileSync(report,pretty(flags),{flag:'wx',mode:0o600});
    result={examined:flags.length,flagged:flags.filter(x=>x.flags.length).length,historical_exposure:'unknown'};
  }else if(command==='reference-card'||command==='reference-submit'){
    const [ledger,partition,configFile,caseId,bundleFile]=args;
    const config=read(configFile);
    check(process.env.P2_REFERENCE_TOKEN&&process.env.P2_REFERENCE_TOKEN===config.access_token,
      'Reference custodian authorization required');
    const evidence=read(bundleFile);
    const service=createReferenceService(database(ledger,command==='reference-card'),
      {partition,reviewers:new Map([[config.reviewer,config.role]])});
    if(command==='reference-card')result=service.inputFor(caseId,evidence);
    else {
      const data=read(args[5]);
      check(data.case_id===caseId,'Reference case changed');
      result=service.submit({...data,evidence,reviewer:config.reviewer,role:config.role,origin:'human_reference'});
    }
  }else if(command==='gold'){
    const [ledger,partition,caseId,bundleFile,approvalLedger]=args;
    const approvals=database(approvalLedger);
    const rules=get(approvals,"SELECT 1 FROM sqlite_schema WHERE name='p2_policy_events'")?approvedRules(approvals):new Map();
    result=createReferenceService(database(ledger),{partition,reviewers:new Map(),ruleApprovals:rules}).gold(caseId,read(bundleFile));
  }else if(command==='evaluate'){
    const [ledger,partition,bundles,opinions,approvalLedger]=args;
    check(partition==='development','P2 evaluation is development-only; holdout remains sealed');
    const db=database(ledger), approvals=database(approvalLedger);
    const rules=get(approvals,"SELECT 1 FROM sqlite_schema WHERE name='p2_policy_events'")?approvedRules(approvals):new Map();
    const service=createReferenceService(db,{partition,reviewers:new Map(),ruleApprovals:rules});
    const cases=read(bundles).map(({case_id,evidence=[],valid_targets,verified_q_relations,spec_errors})=>({
      ...service.gold(case_id,evidence),card:service.inputFor(case_id,evidence).card,evidence,valid_targets,verified_q_relations,spec_errors
    }));
    result=evaluateP2(cases,read(opinions));
  }else if(command==='run'){
    const [ledger,id,bundleFile,configFile]=args;
    const cfg=read(configFile), db=database(ledger,false);
    const input=withSpecReference(frozenInput(db,id,read(bundleFile)));
    check(cfg.provider_id==='mock'||process.env.P2_ENABLE_LIVE==='yes','Live provider requires explicit authorization');
    const provider=cfg.provider_id==='mock'?async()=>({raw:'offline mock',structured:{
      decision:input.card.task_type==='ASSET_DEDUP_VARIANT'?'uncertain':'pending',rationale:'Offline technical fixture',
      policy_rule:'unresolved',risk:'unknown',facts:[],counterexamples:[],unresolved_questions:['No verified fact in this fixture']
    }}):openAICompatible({apiKey:process.env.P2_PROVIDER_KEY,endpoint:cfg.endpoint});
    result=await runAudit(db,{input,provider,mode:cfg.mode,runId:cfg.run_id,models:cfg.models,
      promptVersion:cfg.prompt_version,parameters:cfg.parameters,providerId:cfg.provider_id});
  }else throw new Error('Commands: policy | partition | contamination | reference-card | reference-submit | gold | evaluate | run');
  process.stdout.write(pretty(result));
}catch(error){console.error(error.message);process.exitCode=1;}
finally{for(const db of dbs.reverse())db.close();}
