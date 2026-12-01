const tasks = {
  CATEGORY_SEMANTICS:'目录分类', SCOPE_BOUNDARY:'物品范围', QCODE_VALIDITY:'Q 编号映射',
  ASSET_DEDUP_VARIANT:'款式去重', SPEC_QA:'Spec 质量'
};
const issues = {
  possible_duplicate_tag:'同 Q 标签命中，需人工判同款', possible_missed_duplicate:'身份相同的款式待核对',
  qcode_mismatch:'Q 编号不一致', invalid_spec:'Spec 格式待核对', invalid_dedup_tag:'去重标签待核对'
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const code = value => '<code>'+esc(value)+'</code>';
const list = items => '<ul>'+items.map(item=>'<li>'+item+'</li>').join('')+'</ul>';
const textList = items => list(items.map(esc));

function evidenceView(e) {
  const status = e.retrieval_status === 'retrieved' ? '包内已取证' : '外部引用待核实';
  return '<li><strong>'+esc(e.id)+'</strong> · '+status+' '+esc(e.locator)+
    (e.url ? '<p>来源 '+code(e.url)+'</p>' : '')+
    (e.excerpts?.length ? textList(e.excerpts) : '<p>本包未提供摘录。</p>')+'</li>';
}

function pairView(refs, specAnchors=new Map()) {
  return list(refs.map(s=>(specAnchors.has(s.record_id) ? '<a href="#'+specAnchors.get(s.record_id)+'">'+code(s.record_id)+'</a>' : code(s.record_id))+' · 版本 '+esc(s.spec_version)+
    (s.tag ? ' · '+code(s.tag) : '')+'<br>正文 SHA-256 '+code(s.spec_sha256)));
}

function contextView(ctx) {
  const {specs,...other} = ctx;
  const parts=[];
  if (Object.keys(other).length) parts.push('<pre>'+esc(JSON.stringify(other,null,2))+'</pre>');
  for (const s of specs ?? []) {
    if (s.markdown != null) parts.push('<p>Spec v'+esc(s.version)+' · SHA-256 '+code(s.sha256)+
      '</p><pre>'+esc(s.markdown)+'</pre>');
    else parts.push(pairView([s]));
  }
  return parts.join('');
}

function agreementView(metrics) {
  if (!metrics) return '未记录';
  const {numerator,denominator,rate}=metrics;
  const count=esc(numerator)+' / '+esc(denominator);
  return denominator>0 && Number.isFinite(rate) ?
    count+'（'+esc((100*rate).toFixed(1))+'%）' : count+'（暂无可计分样本）';
}

export function renderHumanReport({report,feedback,cases,sampling,tagCandidates,predictions={}}) {
  const origin = {synthetic:'合成样本',historical:'历史开发样本',production:'生产来源样本'}[report.origin] ?? report.origin;
  const findings=Map.groupBy(feedback,row=>row.case_id);
  const selected=[...cases].sort((a,b)=>Number(findings.has(b.card.case_id))-Number(findings.has(a.card.case_id)));
  const specAnchors = new Map();
  selected.forEach(({card,record_ids},i)=>{
    if (card.task_type==='SPEC_QA') for (const id of record_ids) specAnchors.set(id,'case-'+i);
  });
  const opinions = ['single','dual'].map(mode=>new Map((predictions[mode] ?? []).map(p=>[p.case_id,p])));
  const taskRows=Object.entries(sampling.distribution).map(([task,counts]) =>
    '<tr><th scope="row">'+esc(tasks[task] ?? task)+'</th><td>'+esc(counts.available)+
    '</td><td>'+esc(counts.selected)+'</td><td>'+esc(report.by_task[task]?.feedback ?? 0)+'</td></tr>').join('');
  const cards=selected.map(({card,evidence,record_ids},i) => {
    const matches=findings.get(card.case_id) ?? [];
    const diagnosis=matches.map(item=>'<p><strong>'+esc(issues[item.error_code] ?? item.error_code)+
      '</strong> · '+esc(item.detail)+'</p>'+
      (item.spec_refs?.length ? pairView(item.spec_refs,specAnchors) : '')+
      '<p>反馈 ID '+code(item.feedback_id)+'</p>').join('');
    const decisions = opinions.map((index,modeIndex)=>{
      const opinion=index.get(card.case_id);
      const mode=modeIndex===0?'单角色判断':'双角色综合判断';
      if (!opinion) return mode+' · 无预测记录';
      const label=({pending:'待定',uncertain:'待核实',pass:'通过',needs_changes:'需要修订',
        same:'同款',different:'不同款',variant:'变体',keep:'保留'})[opinion.decision];
      const decision=label ? esc(label)+' '+code(opinion.decision) : code(opinion.decision);
      return mode+' · '+decision+(opinion.target_id?' · 目标 '+code(opinion.target_id):'')+
        (opinion.rationale?'<br>'+esc(opinion.rationale):'')+(opinion.conflict?' · 角色判断有分歧':'');
    });
    return '<details id="case-'+i+'"'+(matches.length?' open':'')+'><summary>'+
      esc(tasks[card.task_type] ?? card.task_type)+' · '+esc(record_ids.join(' / '))+
      ' · '+(matches.length ? '待复核 '+matches.length+' 条' : '无结构反馈')+'</summary>'+
      '<p>'+esc(card.question)+'</p>'+diagnosis+'<h3>审核判断与理由</h3>'+list(decisions)+
      (card.spec_sha256_if_any ? '<p>正文 SHA-256 '+code(card.spec_sha256_if_any)+'</p>' : '')+
      '<h3>来源与定位</h3>'+(evidence.length ? '<ul>'+evidence.map(evidenceView).join('')+'</ul>' :
        '<p>案例未关联来源，事实判断需补证。</p>')+
      '<details><summary>查看原始上下文或 Spec 正文</summary>'+
      (card.contexts ?? []).map(contextView).join('')+'</details></details>';
  }).join('\n');
  const groups=tagCandidates.map(g=>'<details><summary>'+esc(g.key)+' · '+esc(g.members.length)+
    ' 款</summary>'+pairView(g.members,specAnchors)+'</details>').join('');
  const agreement=Object.entries(report.strategies).map(([mode,value])=>
    '<li>'+esc(({single:'单角色',dual:'双角色'}[mode]) ?? mode)+'与人工参考一致 '+
      agreementView(value.aggregate.decision_agreement)+'</li>').join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>B 线人工复核</title><style>
*{box-sizing:border-box}body{max-width:880px;margin:auto;padding:24px 20px 64px;font:16px/1.65 "Source Sans 3",system-ui,sans-serif;color:#202b34;background:#fff}h1{font-size:2rem;margin:0}h2{margin:1.8em 0 .5em}h3{font-size:1em}p{margin:.5em 0}th,td{padding:.35em 1em;border-bottom:1px solid #d6dce0;text-align:left}table{width:100%;border-collapse:collapse}details{border-top:1px solid #ccd4d8;padding:.65em 0}details details{margin:1em 0 .3em}summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere}code,pre{overflow-wrap:anywhere;white-space:pre-wrap;font:0.875rem/1.5 "IBM Plex Mono",monospace}pre{background:#f2f5f5;padding:1em}a{color:#075481}ul{padding-left:1.4em}header p{color:#42535e}.status{padding:.7em 1em;border-left:4px solid #c08a3f;background:#faf5eb}
</style></head><body><main>
<header><h1>B 线人工复核</h1><p>${esc(origin)} · 生产批次 ${code(report.production_run_id)} · 审核方式 ${code(report.provider_id)}</p></header>
<p class="status">本次抽查 <strong>${esc(report.case_count)}</strong> 个案例，生成 <strong>${esc(report.feedback_count)}</strong> 条结构检查反馈，独立人工参考 <strong>${esc(report.human_gold_count)}</strong> 个。${report.human_gold_count===0?'业务判断的正确性待独立验证。':''}</p>
<h2>抽样与评分</h2><p>候选数和抽中数均按审核案例统计。同一款可能参与多项任务。抽样种子 ${code(sampling.seed)}。</p>
<table><thead><tr><th>任务</th><th>候选案例</th><th>已抽查</th><th>反馈条数</th></tr></thead><tbody>${taskRows}</tbody></table>
<ul>${agreement}</ul>
${report.provider_id==='mock'?'<p>本次采用离线 Mock，语义问题保留待定；反馈来自可重复的结构检查。</p>':''}
<p>五类任务按同一批次封存。${report.spec_reference?esc(report.spec_reference.example_count)+' 份写作示例供 Spec 质量对照。':''}人工参考由独立盲标和必要的分歧裁决产生。盲标员先使用单独分发的盲标卡，汇总复核时再阅读本报告。</p>
<h2>逐案复核</h2><p>待复核问题排在前面。查看记录版本、来源摘录与正文，确认结构提示是否对应真实问题；也抽看无反馈案例以发现漏报。</p>${cards}
${groups?'<h2>同 Q 标签候选组</h2><p>以下为整个输入包的候选组，逐案反馈仅覆盖抽中的比较对。</p>'+groups:''}
<h2>运行凭据</h2><p>评估运行 ${code(report.evaluation_run_id)}<br>输入包 SHA-256 ${code(report.bundle_sha256)}</p>
<p><a href="report.json">完整指标</a> · <a href="feedback.jsonl">回传反馈</a> · <a href="sampling.json">抽样清单</a> · <a href="receipt.json">版本与产物哈希</a></p>
</main></body></html>\n`;
}
