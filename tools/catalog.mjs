import {readFileSync,mkdirSync,openSync,readSync,closeSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archive,check,extract,hash,importLegacy,init,inspect,legacyView,open,run,rule,verifyPreservation,write} from './shared/legacy.mjs';
import {inventory,propose} from './shared/proposals.mjs';
import {review,stage,addSpec} from './shared/review.mjs';
import {duplicateQueue,pilot,publish,quality,render} from './shared/delivery.mjs';
import {lookup} from './shared/wikidata.mjs';
import {auditQ} from './shared/q-audit.mjs';
import {auditTree} from './shared/tree-audit.mjs';
import {migrateTreeReview} from './shared/tree-migration.mjs';
import {quota} from './shared/production-quota.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const defaults={db:join(root,'data','catalog.sqlite'),raw:join(root,'data','raw'),reports:join(root,'data','reports'),
  reviews:join(root,'data','reviews'),site:join(root,'data','site')};
const specs={
  'extract':['input','out'], 'init-db':['db'], 'import-legacy':['input','db','out'],
  audit:['db','out'], 'export-legacy':['db','out'], 'propose-migration':['db','out','reports'],
  validate:['db','out','reviews','strict','quota'], 'render-site':['db','out'], 'pilot-sample':['db','out','seed','input'],
  'stage-candidates':['db','input','batch'], 'add-spec':['db','input','id'],
  'review-import':['db','input','reviewer'], publish:['db','out','dry-run','report','expect-manifest'],
  'q-lookup':['qcodes','cache','online'], 'audit-q':['db','out'], 'audit-tree':['db','out'],
  'migrate-tree-review':['db','out','apply','revision']
};
const [command,...args]=process.argv.slice(2);
if (!command || command==='--help' || args.includes('--help')) {
  console.log('Node.js 24+ · node tools/catalog.mjs <command> [options]\n');
  for (const [name,options] of Object.entries(specs)) console.log(name+' '+options.map(o=>'[--'+o+']').join(' '));
  process.exit(0);
}
const options={};
let db, inputHash;
const started=new Date().toISOString();
const record=(status,error=null)=> {
  if (db && !options['dry-run']) run(db,`INSERT INTO run_logs(command,input_hash,rule_version,status,error,started_at)
    VALUES(?,?,?,?,?,?)`,command,inputHash ?? null,rule,status,error,started);
};
try {
  check(Object.hasOwn(specs,command),'未知命令 '+command);
  for (let i=0;i<args.length;i++) {
    const arg=args[i], key=arg.slice(2);
    check(arg.startsWith('--') && specs[command].includes(key) && !Object.hasOwn(options,key),'未知或重复参数 '+arg);
    options[key]=['strict','dry-run','online','apply'].includes(key) ? true : args[++i];
    check(options[key] && (options[key]===true || !options[key].startsWith('--')),'缺少参数值 '+arg);
  }
  const input=() => {
    check(options.input,'需要 --input');
    const content=readFileSync(options.input);
    inputHash=hash(content);
    return content;
  };
  const inputJSON=()=>JSON.parse(input().toString('utf8').replace(/^\uFEFF/,''));
  if (options.quota) check(options.db && options.out && options.reviews,
    '配额预演须显式指定 --db --out --reviews');
  let expectedManifest;
  if (options['expect-manifest']) {
    check(!options['dry-run'] && options.db && options.out,'发布清单绑定须显式指定 --db --out，且仅用于实际发布');
    const content=readFileSync(options['expect-manifest']);
    inputHash=hash(content);
    expectedManifest=JSON.parse(content.toString('utf8').replace(/^\uFEFF/,'')).manifest;
    check(Array.isArray(expectedManifest) && expectedManifest.length,'发布预演必须包含非空 manifest');
  }
  let result;
  if (command==='extract') {
    const html=input(), payload=extract(html);
    result=inspect(payload).counts;
    const out=options.out ?? defaults.raw;
    archive(join(out,'source.html'),html);
    archive(join(out,'source.sha256'),hash(html)+'  source.html\n');
    archive(join(out,'legacy_catalog.json'),payload);
    archive(join(out,'snapshot.json'),JSON.stringify({htmlHash:hash(html),jsonHash:hash(payload),...result},null,2)+'\n');
  } else if (command==='q-lookup') {
    result=await lookup((options.qcodes ?? '').split(','),options.cache ?? join(root,'data','wikidata-cache'),{online:options.online});
  } else if (command==='audit-q') {
    db=open(options.db ?? defaults.db,{readOnly:true});
    result=auditQ(db,options.out ?? join(defaults.reports,'q-audit'));
  } else if (command==='audit-tree') {
    db=open(options.db ?? defaults.db,{readOnly:true});
    result=auditTree(db,options.out ?? join(defaults.reports,'tree-audit'));
  } else if (command==='migrate-tree-review') {
    const path=options.db ?? defaults.db;
    check(readFileSync(path).subarray(0,16).toString()==='SQLite format 3\0','需要已初始化 SQLite 主库');
    db=open(path,{readOnly:!options.apply});
    result=migrateTreeReview(db,{apply:options.apply,revision:options.revision});
    if (options.out) write(options.out,JSON.stringify(result,null,2)+'\n');
  } else {
    const path=options.db ?? defaults.db;
    const initializing=['init-db','import-legacy'].includes(command);
    if (initializing) mkdirSync(dirname(path),{recursive:true});
    else {
      const fd=openSync(path,'r');
      const header=Buffer.alloc(16);
      try { readSync(fd,header); } finally { closeSync(fd); }
      check(header.toString()==='SQLite format 3\0','需要已初始化 SQLite 主库');
    }
    db=open(path);
    init(db);
    switch (command) {
      case 'init-db': result={database:path}; break;
      case 'import-legacy': result=importLegacy(db,input(),options.out ?? defaults.raw); break;
      case 'audit': result=inventory(db,options.out ?? join(defaults.reports,'inventory.md')); break;
      case 'export-legacy':
        verifyPreservation(db);
        write(options.out ?? join(root,'data','exports','legacy_roundtrip.json'),JSON.stringify(legacyView(db)));
        result={exported:true}; break;
      case 'propose-migration': result=propose(db,options.out ?? defaults.reviews,options.reports ?? defaults.reports); break;
      case 'validate': {
        const f=quality(db,options.out ?? defaults.reports);
        duplicateQueue(db,join(options.reviews ?? defaults.reviews,'duplicate_review.csv'));
        const invalid=f.evaluated.filter(r => r.asset.status==='candidate_approved' && r.preReviewBlockers.length);
        check(!f.critical.length && (!options.strict || !invalid.length),
          [...f.critical,...invalid.map(r => r.asset.id+' '+r.preReviewBlockers.join('；'))].join('\n'));
        if (options.quota) {
          const quotaInput=readFileSync(options.quota);
          inputHash=hash(quotaInput);
          quota(db,f,JSON.parse(quotaInput.toString('utf8')),options.out ?? defaults.reports);
        }
        result=f.counts;
        break;
      }
      case 'render-site': result=render(db,options.out ?? defaults.site); break;
      case 'pilot-sample': result=pilot(db,Number(options.seed ?? 20261122),
        options.out ?? join(defaults.reports,'pilot.md'),options.input ? inputJSON() : null); break;
      case 'stage-candidates': result={staged:stage(db,options.batch,inputJSON())}; break;
      case 'add-spec': result={version:addSpec(db,options.id,input())}; break;
      case 'review-import': result={review_ids:review(db,options.reviewer,inputJSON())}; break;
      case 'publish':
        check(options['dry-run'] || options.out,'实际发布须指定独立 --out 目录');
        result=publish(db,options.out,options['dry-run'],expectedManifest);
        if (options.report) write(options.report,JSON.stringify(result,null,2)+'\n');
        if (options.report) result={counts:result.counts,manifest_rows:result.manifest.length,report:options.report};
        break;
    }
    record('ok');
  }
  console.log(JSON.stringify(result,null,2));
} catch (error) {
  try { record('failed',error.message); } catch {}
  console.error(error.message);
  process.exitCode=1;
} finally { db?.close(); }
