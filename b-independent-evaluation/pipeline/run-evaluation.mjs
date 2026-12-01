import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {archive, check, hash} from '../../tools/shared/legacy.mjs';
import {digest, loadPolicyManifest} from '../../tools/shared/audit-contract.mjs';
import {readEvaluationBundle} from './bundle-input.mjs';
import {loadSpecReference} from './spec-reference.mjs';
import {buildCases} from './bundle-cases.mjs';
import {auditCases} from './bundle-audit.mjs';
import {renderHumanReport} from './human-report.mjs';
import {renderBlindView} from './blind-view.mjs';
import {createDemoBundle} from './demo-bundle.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const defaultOut = join(root,'b-independent-evaluation/output');
const json = value => JSON.stringify(value,null,2)+'\n';
const jsonl = items => items.map(item => JSON.stringify(item)+'\n').join('');
const readJSON = path => JSON.parse(readFileSync(path,'utf8'));

// Resolve existing ancestors as well as new output directories.
function physical(path) {
  path = resolve(path);
  return existsSync(path) ? realpathSync(path) : join(physical(dirname(path)),basename(path));
}
function inside(parent,child) {
  const rel = relative(parent,child);
  return !rel || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep));
}

function provenance() {
  const paths = ['package.json','data/migrations/audit_ledger.sql','data/migrations/audit_p2.sql',
    ...['b-independent-evaluation/pipeline','tools/shared'].flatMap(dir => readdirSync(join(root,dir))
      .filter(name => name.endsWith('.mjs')).map(name => dir+'/'+name))].sort();
  let commit = null;
  try {
    commit = execFileSync('git',['-C',root,'rev-parse','--verify','HEAD'],
      {encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  } catch { /* Source distributions carry a code digest without a checkout commit. */ }
  return {git_commit:commit, code_sha256:digest(paths.map(path=>[path,hash(readFileSync(join(root,path)))])),
    node:process.version};
}

function artifacts(dir) {
  const files = [];
  for (const entry of readdirSync(dir,{withFileTypes:true,recursive:true})) {
    if (entry.isDirectory()) continue;
    const path = join(entry.parentPath,entry.name);
    const key = relative(dir,path).split(sep).join('/');
    if (key === 'receipt.json') continue;
    check(entry.isFile(), '评估输出不是常规文件 '+key);
    files.push([key,hash(readFileSync(path))]);
  }
  return Object.fromEntries(files.sort(([a],[b])=>a<b?-1:a>b?1:0));
}

function replay(target, expected) {
  const receipt = readJSON(join(target,'receipt.json'));
  check(receipt.evaluation_run_id === 'eval-'+digest(expected) && digest(receipt.identity) === digest(expected) &&
    digest(artifacts(target)) === digest(receipt.files),'已封存结果与本次输入或产物哈希不符');
  const report = readJSON(join(target,'report.json'));
  return {evaluation_run_id:receipt.evaluation_run_id,directory:target,replayed:true,
    case_count:report.case_count,feedback_count:report.feedback_count,human_gold_count:report.human_gold_count};
}

// Readers can bookmark the most recently opened successful run. The sealed report keeps its own URL.
function publishReadingLink(workspace,result) {
  const page = 'runs/'+basename(result.directory)+'/human-review.html';
  const pointer = join(workspace,'human-review.html');
  const temp = pointer+'.'+randomUUID()+'.tmp';
  try {
    writeFileSync(temp,'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>B 线人工复核</title>'+
      '<meta http-equiv="refresh" content="0; url='+page+'"><a href="'+page+'">打开本次运行的人工复核报告</a></html>',
      {flag:'wx',mode:0o600});
    renameSync(temp,pointer);
  } finally { if (existsSync(temp)) rmSync(temp); }
  return {...result,human_report:join(result.directory,'human-review.html'),blind_review:join(result.directory,'blind','blind-review.html')};
}

export async function evaluateBundle(input, output, {seed='b-development-v1',perTask=20}={}) {
  check(typeof seed==='string' && seed.trim() && Number.isSafeInteger(perTask) && perTask>0,
    '需要非空抽样种子和正整数 --per-task');
  const inputDir = physical(input), workspace = physical(output);
  const runs = join(workspace,'runs'), registry = join(workspace,'bindings'), failures = join(workspace,'rejections');
  check(!inside(inputDir,workspace) && [runs,registry,failures,join(workspace,'human-review.html')].every(path => {
    const location = physical(path);
    return !inside(location,inputDir) && !inside(inputDir,location) && inside(workspace,location);
  }), '输入包与评估写入目录必须隔离');
  let staging;
  try {
    const bundle = readEvaluationBundle(input);
    const sourceRun = bundle.manifest.production_run_id;
    mkdirSync(registry,{recursive:true,mode:0o700});
    // Immutable per workspace, including runs with a different seed or evaluator version.
    archive(join(registry,hash(sourceRun)+'.json'),json({production_run_id:sourceRun,bundle_sha256:bundle.bundleHash}));
    const evaluator = provenance();
    const policy = loadPolicyManifest().manifest;
    const specReference = loadSpecReference();
    const identity = {spec_reference_sha256:specReference.sha256,production_run_id:sourceRun,bundle_sha256:bundle.bundleHash,seed,per_task:perTask,
      evaluator,policy_version:policy.policy_version,policy_sha256:policy.policy_hash,provider:'mock',
      strategies:['single','dual'],partition:'development'};
    const evaluationRunId = 'eval-'+digest(identity);
    const target = join(runs,evaluationRunId);
    if (existsSync(target)) return publishReadingLink(workspace,replay(target,identity));
    mkdirSync(runs,{recursive:true,mode:0o700});
    staging = mkdtempSync(join(runs,'.evaluation-'));
    const {cases,sampling,blindCards,templates,tagCandidates} = buildCases(bundle,{seed,perTask,specReference});
    check(cases.length,'输入包中没有可抽取的开发案例');
    const {report,feedback,predictions} = await auditCases({bundle,cases,specReference,workDir:staging,evaluationRunId,
      evalGitCommit:evaluator.git_commit,evalCodeHash:evaluator.code_sha256});
    const write = (name,data) => writeFileSync(join(staging,name),data,{flag:'wx',mode:0o600});
    write('sampling.json',json(sampling));
    write('dedup-tag-groups.json',json(tagCandidates));
    write('case-map.jsonl',jsonl(cases.map(({card,record_ids},i) => ({
      case_id:card.case_id,record_ids,production_run_id:sourceRun,binding:blindCards[i].binding
    }))));
    write('report.json',json(report));
    write('human-review.html',renderHumanReport({report,feedback,cases,sampling,tagCandidates,predictions}));
    write('feedback.jsonl',jsonl(feedback));
    mkdirSync(join(staging,'blind'),{mode:0o700});
    write('blind/cards.jsonl',jsonl(blindCards));
    write('blind/blind-review.html',renderBlindView(blindCards));
    for (const name of ['labeler_1','labeler_2','adjudicator']) write('blind/'+name+'.jsonl',jsonl(templates[name]));
    const receipt = {evaluation_run_id:evaluationRunId,identity,files:artifacts(staging)};
    write('receipt.json',json(receipt));
    try { renameSync(staging,target); staging=undefined; }
    catch (err) {
      if (!existsSync(target)) throw err;
      return publishReadingLink(workspace,replay(target,identity));
    }
    return publishReadingLink(workspace,{evaluation_run_id:evaluationRunId,directory:target,replayed:false,
      case_count:report.case_count,feedback_count:feedback.length,human_gold_count:report.human_gold_count});
  } catch (error) {
    mkdirSync(failures,{recursive:true,mode:0o700});
    const rejection = {input:inputDir,status:'rejected',reason:error.message};
    archive(join(failures,digest(rejection)+'.json'),json(rejection));
    throw error;
  } finally { if (staging) rmSync(staging,{recursive:true,force:true}); }
}

export async function main() {
  const {values,positionals} = parseArgs({allowPositionals:true,options:{
    bundle:{type:'string'},out:{type:'string'},seed:{type:'string'},'per-task':{type:'string'},help:{type:'boolean'}}});
  const usage = 'node b-independent-evaluation/pipeline/run-evaluation.mjs <demo|demo-tags> [--out <工作目录>]\n'+
    'node b-independent-evaluation/pipeline/run-evaluation.mjs run --bundle <封存包> [--out <工作目录>] [--seed <种子>] [--per-task <正整数>]';
  if (values.help) { console.log(usage); return; }
  check(positionals.length===1,usage);
  const workspace = resolve(values.out ?? defaultOut);
  const options = {seed:values.seed,perTask:values['per-task']===undefined ? undefined : Number(values['per-task'])};
  if (positionals[0]==='run' && values.bundle) {
    console.log(json(await evaluateBundle(values.bundle,workspace,options)));
  } else if (['demo','demo-tags'].includes(positionals[0]) && !values.bundle) {
    const results=[];
    for (const version of [1,2]) {
      const path = createDemoBundle(join(workspace,'fixtures'),version,{tagged:positionals[0]==='demo-tags'});
      results.push(await evaluateBundle(path,workspace,options));
    }
    console.log(json({origin:'synthetic',provider:'mock',initial:results[0],revised:results[1]}));
  } else throw new Error(usage);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
