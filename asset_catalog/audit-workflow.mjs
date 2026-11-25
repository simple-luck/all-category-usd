import {mkdirSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {baselineSnapshot,contextBuilder,inspectSchema} from './src/audit-baseline.mjs';
import {check,get,hash,open,write} from './src/legacy.mjs';
import {buildGold,goldExport,importLabels} from './src/audit-gold.mjs';
import {importDevelopmentOpinions} from './src/audit-agent-intake.mjs';
import {csv} from './src/proposals.mjs';
import {loadPolicyManifest} from './src/audit-contract.mjs';

const [command,...args]=process.argv.slice(2);
const options=Object.fromEntries(Array.from({length:args.length/2},(_,i)=>[args[i*2]?.slice(2),args[i*2+1]]));
const reportRoot='asset_catalog/reports/agent-review';
const path=options.db??'asset_catalog/data/catalog.sqlite';
const ledgerPath=options.ledger??join(reportRoot,'p1','review.sqlite');
function requireLedger(db) {
  check(!get(db,"SELECT name FROM sqlite_schema WHERE type='table' AND name='category_nodes'"),
    '审核账本必须独立于生产库和快照');
}
function loadPolicy() {
  if(!options.policy)loadPolicyManifest();
  const bytes=readFileSync(options.policy??'asset_catalog/docs/review_policy.yaml');
  const policy=JSON.parse(bytes.toString('utf8'));
  if (!options['policy-approval']) return {...policy,approval_status:'draft'};
  const approval=JSON.parse(readFileSync(options['policy-approval'],'utf8'));
  check(approval.policy_sha256===hash(bytes) && approval.policy_version===policy.version &&
    approval.decision==='approved' && typeof approval.reviewer==='string'&&approval.reviewer.trim()&&
    typeof approval.reviewed_at==='string'&&Number.isFinite(Date.parse(approval.reviewed_at)),
  '需人工审批文件绑定规则版本、哈希及审查人');
  return {...policy,approval_status:'approved',approval};
}
try {
  check(args.length%2===0,'参数使用 --key value');
  let result;
  if (command==='snapshot') {
    result=await baselineSnapshot(path,options.html??'docs/category_tree (2)(2).html',options.out??'asset_catalog/reports/agent-review/p0');
  } else if(command==='build-cases') {
    const snapshot=options.db??join(reportRoot,'p0','catalog.sqlite');
    const expected=JSON.parse(readFileSync(options.manifest??join(reportRoot,'p0','manifest.json'),'utf8')).snapshot_sha256;
    const digest=hash(readFileSync(snapshot));
    check(digest===expected,'候选案例必须使用已验证的快照');
    mkdirSync(dirname(ledgerPath),{recursive:true});
    const db=open(snapshot,{readOnly:true}), ledger=open(ledgerPath);
    try { requireLedger(ledger); result=buildGold(db,ledger,digest,options.out??join(reportRoot,'p1')); }
    finally { ledger.close();db.close(); }
  } else if(['label-import','gold-export','dry-run','evaluate','agent-import'].includes(command)) {
    readFileSync(ledgerPath).subarray(0,16).toString() === 'SQLite format 3\0' ||
      check(false,'需先生成独立审核账本');
    const ledger=open(ledgerPath,{readOnly:['gold-export','evaluate'].includes(command)});
    try {
      requireLedger(ledger);
      if(command==='label-import') {
        const input=JSON.parse(readFileSync(options.input,'utf8').replace(/^\uFEFF/,''));
        check(Array.isArray(input),'人工标注文件必须为 JSON 数组');
        result={imported:importLabels(ledger,input,loadPolicy()).length};
      } else if(command==='gold-export') {
        const gold=goldExport(ledger,loadPolicy());
        const out=options.out??join(reportRoot,'p1');
        const lines=items=>items.map(x=>JSON.stringify(x)).join('\n')+'\n';
        write(join(out,'gold.jsonl'),lines(gold.filter(c=>c.split!=='holdout')));
        write(join(out,'holdout','gold.jsonl'),lines(gold.filter(c=>c.split==='holdout')));
        result={candidates:gold.length,human_approved:gold.filter(c=>c.label).length};
      } else if(command==='agent-import') {
        const sources=options.input.split(',');
        const input=sources.flatMap(file=>JSON.parse(readFileSync(file,'utf8')));
        result=importDevelopmentOpinions(ledger,input,options.run);
        if(options.out) {
          write(options.out,JSON.stringify(result,null,2)+'\n');
          csv(join(dirname(options.out),'agent-disputes.csv'),result.conflicts.map(c=>({
            case_id:c.case_id,state:c.state,
            opinions:c.independent_decisions.map(o=>o.role+'='+o.decision).join('；'),
            issues:c.unresolved_questions.join('；')
          })),['case_id','state','opinions','issues']);
        }
      } else if(command==='dry-run') {
        const {dryRun}=await import('./src/audit-dry-run.mjs');
        const wikidataEvidence=options.evidence?JSON.parse(readFileSync(options.evidence,'utf8')):[];
        result=await dryRun(ledger,Number(options.count??20),{wikidataEvidence,online:options.online==='true'});
        if(options.out) write(options.out,JSON.stringify(result,null,2)+'\n');
      } else {
        const {evaluateGold}=await import('./src/audit-evaluation.mjs');
        const gold=goldExport(ledger,loadPolicy());
        const decisions=JSON.parse(readFileSync(options.input,'utf8'));
        result=evaluateGold(gold,decisions.decisions??decisions);
        if(options.out) write(options.out,JSON.stringify(result,null,2)+'\n');
      }
    } finally {ledger.close();}
  } else {
    const db=open(path,{readOnly:true});
    try {
      if(command==='schema-inspect') result=inspectSchema(db);
      else if(command==='context') result=contextBuilder(db,hash(readFileSync(path)))(options.type,options.id);
      else throw new Error('命令：schema-inspect | snapshot | context | build-cases | label-import | gold-export | dry-run | evaluate');
    } finally {db.close();}
    if(options.out) write(options.out,JSON.stringify(result,null,2)+'\n');
  }
  console.log(JSON.stringify(result,null,2));
} catch(error) {console.error(error.stack);process.exitCode=1;}
