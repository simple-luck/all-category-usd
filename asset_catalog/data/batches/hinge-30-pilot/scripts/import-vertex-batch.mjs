import {DatabaseSync,backup} from 'node:sqlite';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const [repo,root,work,liveDir,skuDir,apply,preflight]=process.argv.slice(2);
const app=join(repo,'asset_catalog'), actual=join(app,'data/catalog.sqlite');
const hash=b=>createHash('sha256').update(b).digest('hex');
const get=p=>JSON.parse(readFileSync(p,'utf8'));
const real=get(join(root,liveDir,'review-results.json'));
const base=join(root,skuDir);
const receipt=apply==='apply'?get(preflight):null;
const approval=real.results.filter(x=>x.status==='ready_for_b1'&&(!receipt||receipt.list.some(row=>row.id===x.asset_id&&row.sha256===x.spec_sha256)));
if(receipt&&(receipt.mode!=='isolated'||receipt.source_before!==real.source_sha256||receipt.list.length!==approval.length))throw Error('Preflight mismatch');
if(real.mode!=='vertex'||!approval.length||new Set(approval.map(x=>x.asset_id)).size!==approval.length)throw Error('No valid Vertex acceptance');
if(hash(readFileSync(actual))!==real.source_sha256||existsSync(actual+'-wal'))throw Error('Production snapshot changed');
mkdirSync(work);
const copy=join(work,'before.sqlite');
const read=new DatabaseSync(actual,{readOnly:true});
try{await backup(read,copy);}finally{read.close();}
const target=apply==='apply'?actual:copy;
const {stage,review,addSpec}=await import(pathToFileURL(join(app,'src/review.mjs')));
const {current}=await import(pathToFileURL(join(app,'src/policy.mjs')));
const {open,check}=await import(pathToFileURL(join(app,'src/legacy.mjs')));
const source=get(join(base,'source-index.json'));
const input=get(join(base,'generator-input.json'));
const list=[],blocked=[];
const actor=apply==='apply'?'codex_a_vertex_evidence':'sandbox_hinge_vertex_evidence';
const traits={boundary:'standalone',independentUse:true,usage:'daily',material:'rigid_minor_soft',interaction:'rigid',living:'none',exception:'none'};
const checks={asset_boundary:true,brand_free:true,physics:true,source_claims:true};
const db=open(target);
try{
 for(const result of approval){
  const old=db.prepare('SELECT id,primary_category_id,legacy_leaf_id,status FROM assets WHERE id=?').get(result.asset_id);
  const legacyUrl={microwave_drop:'https://www.rtings.com/microwave/reviews/panasonic/nn-sf57rm',real_b_folding_stand_metronome:'https://www.korg.com/us/products/tuners/ma_2/',microwave_steam:'https://www.help.na.panasonic.com/wp-content/uploads/2023/02/NNDS58_PA0217-11217_ENG.pdf'}[result.asset_id];
  if(old&&(!legacyUrl||!db.prepare('SELECT id FROM evidence WHERE asset_id=? AND url=?').get(old.id,legacyUrl))){blocked.push({id:result.asset_id,reason:'历史款需追加正式来源绑定'});continue;}
  try{
  const id=result.asset_id, draft=readFileSync(join(base,'site',id+'.md'));
  const src=source.find(x=>x.id===id), item=input.find(x=>x.asset_id===id);
  check(hash(draft)===result.spec_sha256,'Spec hash changed');
  const last=result.rounds.at(-1);
  check(['reviewer','skeptic'].every(role=>last.opinions[role]?.decision==='pass'&&Object.keys(checks).every(c=>last.opinions[role].checks.includes(c))),'Missing Vertex approvals');
  const evidence=[...Map.groupBy(last.evidence, x=>x.url)].map(([url,refs])=>({url,locator:[...new Set(refs.map(x=>x.locator))].join(' / '),model:src.model}));
  const facts=item.facts;
  const entry={id,title:item.title,category:src.category,traits,identity:item.title+' / '+src.model,
   differentiator:facts[0].text,features:{structure:facts[0].text,interaction:facts[1].text},evidence};
  if(!old)stage(db,'hinge-30-vertex-nov30',[entry]);
  const r=result;
  const bound=r.rounds.at(-1);
  const verified_urls=old?[legacyUrl]:entry.evidence.map(x=>x.url);
  const [assetReview]=review(db,actor,[{subject:'asset',id:entry.id,decision:'approved',category:entry.category,traits:entry.traits,identity:entry.identity,features:entry.features,differentiator:entry.differentiator,
   reason:'原厂链接、型号和刚体交互已核对，Vertex 双角色复审通过',verified_urls,review_binding:bound.key,source_receipts:bound.evidence}]);
  const version=addSpec(db,entry.id,readFileSync(join(base,'site',entry.id+'.md')));
  const spec=current(db,entry.id);
  check(spec.version===version&&spec.sha256===r.spec_sha256,'Spec version mismatch');
  const [specReview]=review(db,actor,[{subject:'spec',id:entry.id,decision:'approved',
    reason:'Google Vertex 双角色审核通过，按当前版本及 SHA-256 批准',version,sha256:spec.sha256,checks,
    review_binding:bound.key,evidence:verified_urls,source_receipts:bound.evidence}]);
  list.push({id:entry.id,version,sha256:spec.sha256,assetReview,specReview});
  }catch(error){blocked.push({id:result.asset_id,reason:error.message});}
 }
}finally{db.close();}
const validate=join(work,'validate.sqlite');
const verified=new DatabaseSync(target,{readOnly:true});
try{await backup(verified,validate);}finally{verified.close();}
const run=(command,...args)=>JSON.parse(execFileSync(process.execPath,[join(app,'catalog.mjs'),command,'--db',validate,...args],{encoding:'utf8'}));
const strict=run('validate','--strict','--out',join(work,'validation'),'--reviews',join(app,'data/reviews'));
const preview=run('publish','--dry-run','--report',join(work,'publish-preview.json'));
const result={mode:apply==='apply'?'production':'isolated',source_before:real.source_sha256,source_after:hash(readFileSync(actual)),list,blocked,strict,preview};
writeFileSync(join(work,'receipt.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
