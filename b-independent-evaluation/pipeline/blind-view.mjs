const taskNames = {
  CATEGORY_SEMANTICS:'目录分类', SCOPE_BOUNDARY:'物品范围', QCODE_VALIDITY:'Q 映射',
  ASSET_DEDUP_VARIANT:'款式去重', SPEC_QA:'Spec 质量'
};
const featureNames = {shape:'形状',structure:'结构',dimensions:'尺寸',material_function:'材质与功能',interaction:'交互'};
const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const list = values => (values ?? []).filter(Boolean).map(v=>'<li>'+escape(v)+'</li>').join('');
const field = (title,value) => value == null || value === '' ? '' :
  '<p><b>'+escape(title)+'</b> '+escape(value)+'</p>';
function sourceLink(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (['https:','http:'].includes(url.protocol)) {
      return '<a rel="noreferrer" href="'+escape(url.href)+'">'+escape(value)+'</a>';
    }
  } catch { /* Retain an invalid source location as plain text. */ }
  return escape(value);
}
const nodeNames = nodes => (nodes ?? []).map(n=>[n.id,n.name].filter(Boolean).join(' ')).join('、');

function renderContext(c,task) {
  const asset=c.asset ?? {}, category=c.category ?? {};
  const features=Object.entries(featureNames).map(([key,title])=>field(title,asset.features?.[key])).join('');
  const entities=(c.entities ?? []).map(q=>'<li>'+escape([q.qcode,q.label,q.description].filter(Boolean).join(' · '))+
    (q.url?' '+sourceLink(q.url):'')+'</li>').join('');
  const specs=task==='SPEC_QA' ? (c.specs ?? []).map(s=>field('版本',s.version)+field('正文 SHA-256',s.sha256)+
    '<pre>'+escape(s.markdown)+'</pre>').join('') : '';
  return '<article>'+field('目录',[category.id,category.name].filter(Boolean).join(' '))+
    field('上级目录',nodeNames(c.path))+field('同级目录',nodeNames(c.siblings))+field('子目录',nodeNames(c.children))+
    field('款式',[asset.id,asset.title].filter(Boolean).join(' '))+field('所在目录',asset.category_id)+features+
    field('正文 Q',c.markdown_qcode)+field('候选 Q',(c.candidate_qcodes ?? []).join('、'))+
    (entities?'<ul>'+entities+'</ul>':'')+specs+'</article>';
}

function renderCase({card,evidence=[],allowed_actions=[],rules=[]}) {
  const task=card.task_type;
  const label=(card.contexts ?? []).map(c=>c.asset?.title || c.asset?.id || c.category?.name || c.category?.id)
    .filter(Boolean).join(' / ') || card.subject_id;
  const sources=evidence.map(s=>'<li><strong>'+escape(s.id)+'</strong> '+sourceLink(s.url)+
    field('出处',s.locator)+field('获取时间',s.retrieved_at)+
    (s.retrieval_status==='unverified'?'<p>外部来源待独立核实。</p>':'')+
    (s.excerpts?.length?'<ul>'+list(s.excerpts)+'</ul>':'')+'</li>').join('');
  const ruleIds=rules.map(r=>r.id).filter(Boolean).join('、');
  return '<details><summary>'+escape(label)+'</summary><p class="id">'+escape(card.case_id)+'</p>'+
    '<h3>'+escape(card.question)+'</h3>'+(card.contexts ?? []).map(c=>renderContext(c,task)).join('')+
    '<h4>来源与原文摘录</h4>'+(sources?'<ul>'+sources+'</ul>':'<p>本卡未附来源。请记录待核实事项。</p>')+
    field('可选判断',allowed_actions.join('、'))+field('参考规则',ruleIds)+'</details>';
}

export function renderBlindView(blindCards) {
  const grouped=Map.groupBy(blindCards, b=>b.card.task_type);
  const sections=Object.entries(taskNames).filter(([task])=>grouped.has(task)).map(([task,name])=>
    '<section><h2>'+escape(name)+'</h2>'+grouped.get(task).map(renderCase).join('')+'</section>').join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
<title>独立盲标材料</title><style>
body{max-width:52rem;margin:2rem auto;padding:0 1rem 3rem;color:#1d2a35;font:1rem/1.65 system-ui,sans-serif;overflow-wrap:anywhere}a{color:#075698}
h1,h2,h3{line-height:1.35}h2{margin-top:2rem}h3,h4{margin-bottom:.5rem}details{border:1px solid #c9d1d8;border-radius:.3rem;margin:.55rem 0;padding:.7rem 1rem}summary{cursor:pointer;font-weight:650}article{border-left:3px solid #c0ccd5;padding-left:.8rem}p{margin:.4rem 0}pre{white-space:pre-wrap;background:#f4f6f7;padding:.8rem;font:inherit}.id{font-size:.85rem;color:#526372}nav{margin-top:.8rem}nav a{margin-right:1rem}
</style></head><body><h1>独立盲标材料</h1>
<p>按案例阅读原始资料，独立判断并引用证据编号。此页供阅读。请在个人模板副本中填写判断、依据与曝光声明，按团队流程交给保管人。</p>
<nav aria-label="空白模板"><a href="labeler_1.jsonl" download>标注员一模板</a><a href="labeler_2.jsonl" download>标注员二模板</a><a href="adjudicator.jsonl" download>分歧裁决模板</a></nav>
${sections || '<p>本次没有盲标案例。</p>'}</body></html>\n`;
}
