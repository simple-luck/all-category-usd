import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { check, hash, open, get } from '../shared/legacy.mjs';
import { deliveryQ, parseSpec, validSlug } from '../shared/policy.mjs';
import { renderModeling } from '../shared/spec-modeling.mjs';

const { values: opts } = parseArgs({ options: {
  db: {type:'string'}, input: {type:'string'}, audit: {type:'string'}, out: {type:'string'}, draft: {type:'boolean'}
}});
check(opts.db && opts.input && opts.out, '需要 --db、--input 和新目录 --out');
const read = path => JSON.parse(readFileSync(path,'utf8'));
const input = read(opts.input);
const audit = opts.audit ? read(opts.audit) : null;
const template = readFileSync(new URL('../templates/spec_template.md',import.meta.url),'utf8').replaceAll('\r\n','\n');
const db = open(opts.db,{readOnly:true});
const sections=['description','interactions','constraints'];
const clean = value => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value);
const ids = new Set();
let specs;
try {
  db.exec('BEGIN');
  check(Array.isArray(input) && input.length,'需要至少一条款式输入');
  specs = input.map(({asset_id,title,sources,facts,unknowns,notes=[],overall,components,overview}) => {
    check(validSlug(asset_id) && clean(title) && !ids.has(asset_id),'无效或重复的资产 '+asset_id);
    ids.add(asset_id);
    const asset = get(db,'SELECT * FROM assets WHERE id=?',asset_id);
    const category = asset && get(db,'SELECT * FROM category_nodes WHERE id=?',asset.primary_category_id);
    const q = asset && deliveryQ(db,asset);
    check(category?.status==='approved' && category.kind==='object_type' && q,'物品类型或交付 Q 待批准 '+asset_id);
    check(Array.isArray(sources) && sources.length && sources.every(source =>
      clean(source.id) && clean(source.locator) && /^https:\/\//.test(source.url) &&
      get(db,'SELECT id FROM evidence WHERE asset_id=? AND url=?',asset_id,source.url)),'来源必须已登记并定位 '+asset_id);
    const sourceIds=new Set(sources.map(source=>source.id));
    check(sourceIds.size===sources.length && Array.isArray(facts) && facts.every(fact =>
      clean(fact.id) && clean(fact.text) && sections.includes(fact.section) &&
      Array.isArray(fact.source_ids) && fact.source_ids.length && fact.source_ids.every(id=>sourceIds.has(id))),
    '每条正文声明都须绑定本款来源 '+asset_id);
    check(overview === undefined || (clean(overview?.text) && Array.isArray(overview.source_ids) &&
      overview.source_ids.length > 0 && overview.source_ids.every(id=>sourceIds.has(id))),
      asset_id+' 的整段描述须为单行正文并绑定已登记来源');
    check(new Set(facts.map(fact=>fact.id)).size===facts.length,'声明 ID 重复 '+asset_id);
    check(sections.every(section=>facts.some(fact=>fact.section===section)) &&
      Array.isArray(unknowns) && unknowns.every(clean) && Array.isArray(notes) && notes.every(clean),'缺少正文段落，或建模备注格式无效 '+asset_id);
    const extract=section=>facts.filter(fact=>fact.section===section).map(fact=>fact.text);
    const bullets=lines=>lines.map(line=>'- '+line).join('\n');
    const modeling=renderModeling({overall,components,sourceIds,unknowns,notes,assetId:asset_id,draft:opts.draft});
    const replacements={asset_name:asset_id, approved_category:category.delivery_category, approved_qcode:q.qcode, title,
      '整机描述':overview?.text.trim() ?? extract('description').map(text=>/[。！？.!?]$/.test(text.trim())?text.trim():text.trim()+'。').join('')+modeling.description,
      '刚体与机构交互':bullets(extract('interactions')), '支撑、间隙、连接和活动范围':bullets([...extract('constraints'),...modeling.constraintNotes])};
    const body=template.replace(/\{\{([^}]+)\}\}/g,(_,key)=>replacements[key] ?? '');
    const markdown=body.trimEnd()+modeling.appendix+'\n';
    check(!parseSpec(Buffer.from(markdown)).errors.length,'生成的 Spec 格式无效 '+asset_id);
    return {asset_id,title,category_id:category.id,qcode:q.qcode,sha256:hash(markdown),markdown,sources,facts,overall,components,notes,overview,modeling_gaps:modeling.gaps};
  });
} finally { db.close(); }

const out=resolve(opts.out);
mkdirSync(out);
const write=(path,data)=>writeFileSync(join(out,path),data,{flag:'wx'});
const json=data=>JSON.stringify(data,null,2)+'\n';
for(const spec of specs) write(spec.asset_id+'.md',spec.markdown);
write('draft-input.json',json(specs.map(spec=>({asset_id:spec.asset_id,draft:spec.asset_id+'.md',
  evidence_notes:spec.sources.map(source=>source.url+' '+source.locator).join(' | ')}))));
const qa=spawnSync(process.execPath,[fileURLToPath(new URL('./draft-review.mjs',import.meta.url)),
  '--db',opts.db,'--input',join(out,'draft-input.json'),'--out',join(out,'qa.json')],{encoding:'utf8'});
check(qa.status===0,qa.stderr||qa.stdout||'草稿校验无法启动');
const review=read(join(out,'qa.json'));
write('evidence.json',json(specs.map(({markdown,...spec})=>spec)));
const esc=value=>String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const labels={keep:'保留',pending:'待补证',reviewer:'审核员',skeptic:'独立复核',challenge:'反证检查'};
const tag=value=>esc(labels[value]??value);
const casesByCategory=Map.groupBy(audit?.details ?? [],c=>c.category_id);
const catalog=(audit?.attempted_categories ?? []).map(([id,name])=>{
  const cases=casesByCategory.get(id)??[];
  return '<details><summary><code>'+esc(id)+'</code> '+esc(name)+'<span>'+cases.map(c=>c.task==='CATEGORY_SEMANTICS'?'分类 '+c.opinions.map(o=>tag(o.decision)).join(' / '):'范围 '+c.opinions.map(o=>tag(o.decision)).join(' / ')).join(' · ')+'</span></summary>'+
    cases.map(c=>'<h3>'+ (c.task==='CATEGORY_SEMANTICS'?'分类审核':'范围审核')+'</h3><ul>'+c.opinions.map(o=>'<li><strong>'+tag(o.role)+' · '+tag(o.decision)+'</strong> '+esc(o.reason)+'</li>').join('')+'</ul>').join('')+'</details>';
}).join('');
const specCards=specs.map((spec,index)=>{
  const record=review.records[index];
  const sourceLinks=spec.sources.map(source=>'<li><a href="'+esc(source.url)+'">'+esc(source.locator)+'</a></li>').join('');
  const claims=spec.facts.map(fact=>'<li>'+esc(fact.text)+' <code>'+esc(fact.source_ids.join(', '))+'</code></li>').join('');
  const blockers=[...record.gate.draft_blockers,...record.gate.current_blockers];
  return '<article><h3>'+esc(spec.title)+'</h3><p><code>'+esc(spec.asset_id)+'</code> · '+esc(spec.category_id)+' / '+esc(spec.qcode)+' · '+(record.draft.errors.length?'校验失败':spec.modeling_gaps.length?'待补证 '+spec.modeling_gaps.length+' 项':'建模字段齐备，待审批')+'</p>'+
    '<p><a href="'+esc(spec.asset_id)+'.md">下载 Markdown</a></p><pre>'+esc(spec.markdown)+'</pre>'+
    '<h4>来源与声明</h4><ul>'+sourceLinks+'</ul><details><summary>逐条声明的来源编号</summary><ul>'+claims+'</ul></details>'+
    '<h4>交付门槛</h4><p>'+esc(blockers.join('、'))+'</p><details><summary>草稿 SHA-256</summary><code>'+esc(spec.sha256)+'</code></details></article>';
}).join('');
write('index.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
'<title>生产试点审阅</title><style>body{margin:0;background:#f3f5f0;color:#172723;font:16px/1.6 system-ui,sans-serif}main{max-width:1080px;margin:auto;padding:36px 20px}h1{font-size:clamp(2rem,6vw,3.5rem);line-height:1.15}nav a{margin-right:18px}a{color:#145a4b}section{margin:40px 0}details,article{background:#fff;border:1px solid #d4ddd4;border-radius:10px;padding:12px 16px;margin:8px 0}summary{cursor:pointer}summary span{display:block;font-size:.9rem;color:#435952}pre{white-space:pre-wrap;background:#f1f4ef;padding:16px;border-radius:6px}code,pre{overflow-wrap:anywhere}strong{color:#214f43}</style>'+
'<main><header><h1>生产试点审阅</h1><p>Spec 生成 · 隔离运行</p><nav>'+(audit?'<a href="#catalog">目录审核记录</a>':'')+'<a href="#specs">生成的 Spec</a><a href="qa.json">B-1 核查报告</a></nav></header>'+
(audit?'<section id="catalog"><h2>目录审核记录</h2><p>'+audit.request_count+' 次真实 API 请求 · '+audit.attempted_categories.length+' 个目录 · '+audit.completed_cases+' 个完成案例。展开目录可看各角色理由。</p>'+catalog+'</section>':'')+
'<section id="specs"><h2>生成的 Spec</h2><p>'+specs.length+' 份草稿 · '+review.records.filter(r=>r.gate.draft_delivery_eligible).length+' 份可正式交付。草稿依据下列已经定位的实物资料生成。</p>'+specCards+'</section></main></html>');
console.log(JSON.stringify({out,specs:specs.length,qa:JSON.parse(qa.stdout)}));

