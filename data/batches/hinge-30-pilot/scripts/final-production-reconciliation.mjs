import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
const [root,path,site]=process.argv.slice(2);
const read=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
const sources=read(site+'/source-index.json');
const specOf=new Map(read(site+'/site/evidence.json').map(x=>[x.asset_id,x]));
const runs=['formal-review-retry','formal-30-live-batch2','formal-30-live-batch3','formal-30-live-batch4','formal-30-live-batch5'];
const verdicts=new Map(),calls=[];
for(const folder of runs)if(existsSync(join(root,folder,'review-results.json'))){
 const x=read(folder+'/review-results.json'); calls.push({folder,requests:x.requests_this_run});
 for(const row of x.results)verdicts.set(row.asset_id,row);
}
const db=new DatabaseSync(path,{readOnly:true});
const byId=db.prepare("SELECT a.status, s.version,s.sha256,r.id review_id,r.decision FROM assets a LEFT JOIN spec_versions s USING(asset_id) LEFT JOIN reviews r ON r.subject='spec' AND r.subject_id=a.id AND r.spec_version=s.version AND r.spec_sha256=s.sha256 WHERE a.id=? ORDER BY s.version DESC,r.id DESC LIMIT 1".replace('USING(asset_id)','ON s.asset_id=a.id'));
const list=sources.map(row=>{
 const draft=specOf.get(row.id), result=byId.get(row.id), semantic=verdicts.get(row.id);
 const formal=result?.status==='candidate_approved'&&result.decision==='approved'&&result.sha256===draft.sha256;
 return {...row,title:draft.title,formal,result,model:semantic?.status??'未提交',errors:semantic?.errors?.map(x=>x.reason)??[],gaps:draft.modeling_gaps};
});
db.close();
const n=list.filter(x=>x.formal).length;
const cell=x=>String(x??'').replaceAll('|','\\|').replace(/\s+/g,' ');
const md=['# 铰链 Spec 正式入库对账','','目标 30。按正式 SQLite 当前正文和审批哈希核对，已入库 '+n+'，缺 '+(30-n)+'。','',
'| 物品 | 生产状态 | 当前复审或待核事项 | 原厂资料 |','| --- | --- | --- | --- |',
...list.map(x=>'| '+[x.title+' · '+x.id,x.formal?'已入库 v'+x.result.version+' · 审核 '+x.result.review_id:'待审',x.formal?'': [...x.gaps,...x.errors,x.model].filter(Boolean).join('；'),'[来源]('+x.url+') '+x.locator].map(cell).join(' | ')+' |'),
'','[审阅页]('+site+'/site/index.html)。','','## Google Vertex 运行次数','',...calls.map(x=>'- ['+x.folder+']('+x.folder+'/review-results.json) · '+x.requests+' 次请求位已使用'),''];
writeFileSync(join(root,'30份正式入库对账.md'),md.join('\n'));writeFileSync(join(root,'30份正式入库对账.json'),JSON.stringify({n,calls,list},null,2));
console.log(JSON.stringify({n,drafts:list.length,local:list.filter(x=>!x.gaps.length).length,requests:calls.reduce((a,c)=>a+c.requests,0)}));
