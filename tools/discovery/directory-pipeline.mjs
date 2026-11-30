import {DatabaseSync,backup} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {execFileSync} from 'node:child_process';
import {check,open,rule} from '../shared/legacy.mjs';
import {review} from '../shared/review.mjs';
import {createDirectorySearch} from './directory-search.mjs';
const {values:o}=parseArgs({options:{db:{type:'string'},out:{type:'string'},research:{type:'string'},reviews:{type:'string'},'live-review':{type:'boolean'},'discover-live':{type:'boolean'},'search-fixture':{type:'string'}}});
check(o.db&&o.out&&o.research&&o.reviews,'需要 --db --out --research --reviews');
const source=resolve(o.db),root=resolve(o.out),target=join(root,'catalog.sqlite');
check(!existsSync(root),'使用新的输出目录，保留上一轮审查记录');
const sha=b=>createHash('sha256').update(b).digest('hex');
const original=sha(readFileSync(source));
check(!existsSync(source+'-wal'),'请使用已封存的 SQLite 快照');
const config=JSON.parse(readFileSync(o.research,'utf8'));
const jobs=config.jobs??[];
check(Array.isArray(jobs)&&jobs.length<=30&&Array.isArray(config.hosts)&&config.hosts.length,'配置需要可信官网域名，每批最多 30 个取证任务');
check(!(o['discover-live']&&o['search-fixture']),'真实与模拟搜索必须分别运行');
const search=o['discover-live']||o['search-fixture']?await createDirectorySearch({live:o['discover-live'],fixture:o['search-fixture'],config:config.search??{},hosts:new Set(config.hosts)}):null;
const read=open(source,{readOnly:true});
mkdirSync(root,{recursive:true});
let nodes;
try {
  await backup(read,target);
  nodes=read.prepare('SELECT * FROM category_nodes ORDER BY id').all();
} finally {read.close();}
const cli=fileURLToPath(new URL('./catalog.mjs',import.meta.url));
const execute=(command,...args)=>execFileSync(process.execPath,[cli,command,'--db',target,...args],{encoding:'utf8'});
const audit=join(root,'tree-audit');
execute('audit-tree','--out',audit);
const rows=line=>Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g),m=>(m[1]??m[2]).replaceAll('""','"'));
const pairs=readFileSync(join(audit,'potential_overlaps.csv'),'utf8').split(/\r?\n/).filter(Boolean).slice(1).map(rows);
const signals=new Map();
for(const [left,lp,right,rp,location,reasons] of pairs) {
  for(const [id,peer,path] of [[left,right,rp],[right,left,lp]]) {
    if(!signals.has(id)) signals.set(id,[]);
    signals.get(id).push({peer,path,reasons,location});
  }
}
const historical=new Map();
if(config.historical_queue) {
  const lines=readFileSync(config.historical_queue,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);
  const columns=rows(lines.shift());
  const idIndex=columns.indexOf('id'), nextIndex=columns.indexOf('next');
  check(idIndex>=0&&nextIndex>=0,'历史未决队列缺 id 或 next');
  for(const line of lines) {
    const row=rows(line);
    if(/分歧|政策|结构变更/.test(row[nextIndex]??'')) historical.set(row[idIndex],row[nextIndex]);
  }
}
const allowed=new Set(config.hosts);
const safe=value=>{
  const url=new URL(value);
  check(url.protocol==='https:'&&allowed.has(url.hostname)&&!url.username&&!url.password&&!url.port,'来源超出许可域');
  return url;
};
const cache=new Map();
async function get(value) {
  const url=safe(value);
  if(cache.has(url.href)) return cache.get(url.href);
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
  check(response.ok&&response.body,'官网返回 '+response.status);
  const chunks=[];let total=0;
  for await (const chunk of response.body) {
    total+=chunk.length;
    check(total<=4*1024*1024,'官网响应超出上限');
    chunks.push(chunk);
  }
  const body=Buffer.concat(chunks);
  const digest=sha(body);
  writeFileSync(join(root,digest+'.html'),body);
  const result={url:url.href,digest,html:body.toString('utf8')};
  cache.set(url.href,result);
  return result;
}
const strip=html=>html.replace(/<(script|style|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
const reports=[];
const approvals=[];
const existingJobs=new Set(jobs.map(job=>job.id));
const autoIds=config.search?.ids;
check(!autoIds||Array.isArray(autoIds),'自动取证 ID 清单无效');
const candidates=nodes.filter(node=>node.status==='needs_review'&&!existingJobs.has(node.id)&&(!autoIds||autoIds.includes(node.id)));
const automatic=search?candidates.slice(0,Math.min(config.search.limit,30-jobs.length)):[]; 
for(const job of [...jobs,...automatic.map(node=>({id:node.id,automatic:true,seeds:[],must_include:[]}))]) {
  const node=nodes.find(n=>n.id===job.id);
  check(node?.status==='needs_review','任务需要一个待审节点 '+job.id);
  check((job.automatic||Array.isArray(job.must_include)&&job.must_include.length && job.must_include.every(x=>typeof x==='string'&&x.trim())) &&
    Array.isArray(job.seeds)&&job.seeds.length<=3,'每项需要关键词与有限官网目录');
  const report={id:node.id,name:node.name,signals:signals.get(node.id)??[],evidence:[],errors:[],flags:[]};
  const urls=new Set();
  if(job.automatic) {
    const context={id:node.id,name:node.name,parent:nodes.find(n=>n.id===node.parent_id)?.name,
      definition:node.definition_in,historical:historical.get(node.id),
      overlaps:report.signals.slice(0,8),synonyms:JSON.parse(node.synonyms??'[]')};
    report.search=await search.discover(node,context);
    for(const url of report.search.candidates)urls.add(url);
    if(!urls.size)report.flags.push('没有通过可信域检查的搜索来源');
  }
  for(const url of job.seeds) {
    try {
      const page=await get(url);
      for(const [,href,caption] of page.html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        if(!job.must_include.some(word=>(href+' '+strip(caption)).toLowerCase().includes(word.toLowerCase()))) continue;
        try {
          const link=safe(new URL(href.replaceAll('&amp;','&'),page.url));
          if(link.pathname!==new URL(page.url).pathname && !/\.pdf$/i.test(link.pathname)) {link.hash='';urls.add(link.href);}
        } catch {}
        if(urls.size>=4)break;
      }
      if(urls.size<4)urls.add(page.url);
    } catch(e){report.errors.push({url,error:e.message});}
  }
  for(const url of [...urls].slice(0,4)) {
    try {
      const page=await get(url);
      const content=page.html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]??page.html;
      const text=strip(content);
      const titleTerms=(report.search?.titles[url]??'').match(/[a-z]{5,}/gi)?.slice(0,5)??[];
      const terms=job.automatic?[node.name,...titleTerms,'product specifications','product details','operating instructions','how to use','specifications','产品特点','使用说明']:job.must_include;
      const matches=terms.map(word=>({word,index:text.toLowerCase().indexOf(word.toLowerCase())}));
      const selected=job.automatic?matches.filter(x=>x.index>=0).slice(0,4):matches;
      if(selected.length&&selected.every(x=>x.index>=0))report.evidence.push({url:page.url,sha256:page.digest,
        excerpts:selected.map(({word,index})=>({locator:word,text:text.slice(Math.max(0,index-55),index+word.length+140)}))});
    }catch(e){report.errors.push({url,error:e.message});}
  }
  if(report.signals.length)report.flags.push('现有树审计报告疑似重叠');
  if(historical.has(node.id))report.flags.push('历史初审未决：'+historical.get(node.id));
  if(job.open_question)report.flags.push(job.open_question);
  if(!report.evidence.length)report.flags.push('缺少可定位的独立实物证据');
  const decision=job.existing_review;
  const isLeaf=!nodes.some(n=>n.parent_id===node.id);
  const parent=nodes.find(n=>n.id===node.parent_id);
  if(!isLeaf||parent?.status!=='approved')report.flags.push('非叶节点或父级仍待审，需核对整树影响');
  if(!report.flags.length&&decision) {
    check(decision.subject==='category'&&decision.id===node.id&&decision.decision==='approved'&&
      decision.kind==='object_type'&&decision.parent_id===node.parent_id,'仅允许原位确认的已核证类型决定');
    approvals.push({...decision,source_receipts:report.evidence.map(({url,sha256})=>({url,sha256}))});
    report.status='eligible_for_import';
  } else report.status='pending';
  if(!decision&&!report.flags.length)report.flags.push('证据已备，待语义复审；没有可复用的核证决定');
  reports.push(report);
}
const packets=reports.filter(item=>item.evidence.length).map(item=>({category_id:item.id,
  references:item.evidence.flatMap((page,index)=>page.excerpts.map((evidence,i)=>({
    id:item.id+'-'+index+'-'+i, url:page.url, locator:'原厂正文关键词 '+evidence.locator,
    query:evidence.locator, retrieved_on:new Date().toISOString().slice(0,10), statement:evidence.text,
  }))),
}));
const packetPath=join(root,'review-input.json');
writeFileSync(packetPath,JSON.stringify(packets,null,2)+'\n');
if(packets.length) {
  check(!o['live-review']||packets.length<=2,'真实模型沿用既有两目录授权上限');
  execFileSync(process.execPath,[fileURLToPath(new URL('./directory-evidence.mjs',import.meta.url)),
    '--db',target,'--sources',packetPath,'--out',join(root,'agent-review'),...(o['live-review']?['--live']:[])],
  {encoding:'utf8'});
  if(o['live-review']) {
    const opinions = JSON.parse(readFileSync(join(root,'agent-review','results.json'),'utf8'));
    // An unchecked or incomplete live result blocks importing this batch.
    check(opinions.mode==='vertex'&&opinions.results.length===packets.length,'真实复审未完成');
    for(const report of reports.filter(item=>item.status==='eligible_for_import')) {
      report.status='pending';
      report.flags.push('真实复审意见待核对，隔离批次保留原状态');
    }
    approvals.length=0;
  }
}
const db=open(target);
try {
  const receipt=approvals.length?review(db,'sandbox-catalog-evidence-pipeline',approvals):[];
  for (const [i,approval] of approvals.entries()) {
    const item=reports.find(entry=>entry.id===approval.id);
    item.status='approved_in_copy';item.review_id=receipt[i];
  }
} finally {db.close();}
execute('validate','--strict','--out',join(root,'validation'),'--reviews',resolve(o.reviews));
check(sha(readFileSync(source))===original,'输入库在运行期间改变');
const investigated=new Set(reports.map(row=>row.id));
const unprocessed=nodes.filter(n=>n.status==='needs_review'&&!investigated.has(n.id));
const summary={source_sha256:original,output_sha256:sha(readFileSync(target)),policy:rule,processed:reports.length,
  approved:approvals.length,reports,unprocessed:unprocessed.map(n=>({id:n.id,name:n.name,signals:signals.get(n.id)??[],historical:historical.get(n.id)}))};
if(search)writeFileSync(join(root,'search-receipts.json'),JSON.stringify(search.receipts,null,2)+'\n');
writeFileSync(join(root,'receipt.json'),JSON.stringify(summary,null,2)+'\n');
const esc=value=>String(value??'').replaceAll('|','\\|').replace(/\s+/g,' ');
writeFileSync(join(root,'决策清单.md'),['# 目录审核批次','', '隔离库 '+reports.length+' 项复核，'+approvals.length+' 项批准，未研究 '+unprocessed.length+' 项。','',
'| 目录 | 结果 | 冲突或缺口 | 实物来源 |','| --- | --- | --- | --- |',
...reports.map(r=>'| '+[r.id+' '+r.name,r.status,[...r.flags,...r.signals.map(s=>s.peer+' '+s.reasons)].join('；'),
r.evidence.map(e=>'[官网]('+e.url+')').join(' ')].map(esc).join(' | ')+' |'),
'','## 本批之外的疑似重叠','',
...unprocessed.filter(n=>signals.has(n.id)||historical.has(n.id)).map(n=>'- '+n.id+' '+n.name+' · '+[historical.get(n.id),...(signals.get(n.id)??[]).map(s=>s.peer+' '+s.reasons)].filter(Boolean).join('；')),
'','全部未运行节点见 receipt.json。',''].join('\n'));
console.log(JSON.stringify({processed:reports.length,approved:approvals.length,unprocessed:unprocessed.length,output:target}));
