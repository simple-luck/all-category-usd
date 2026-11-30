const $=id=>document.getElementById(id);
const typeNames={CATEGORY_SEMANTICS:'分类',SCOPE_BOUNDARY:'范围',QCODE_VALIDITY:'Q 映射',ASSET_DEDUP_VARIANT:'去重',SPEC_QA:'Spec'};
const stages={definition:'政策定标',calibration:'规则校准',holdout:'盲测保留'};
const risks={typical:'典型',boundary:'边界',counterexample:'反例候选',pending:'待查证'};
const states={unreviewed:'未审',draft:'草稿',submitted:'已提交初判',finalized:'人工标注已定稿',needs_evidence:'待补证',dispute:'有争议'};
const names={keep:'保留',move:'移动',promote:'提升为类型',subtype:'降为款式',merge:'合并',exclude:'排除',
  pending:'待查证',in_scope:'纳入',out_of_scope:'排除',standalone:'独立物品',component:'组件',set_member:'套装成员',
  yes:'是',no:'否',depends_on_spec:'取决于 Spec',exact:'精确匹配',broader:'Q 范围更宽',narrower:'Q 范围更窄',related:'仅相关',
  invalid:'不适用或编号无效',same:'同款（保留主资产）',variant:'同类型不同款',different:'不同物品',
  uncertain:'待查证',pass:'通过',needs_changes:'需要修改'};
const scopeLabels={project_scope:'项目范围',asset_identity:'资产身份',separately_counted:'独立计数',component_rigid_body:'组件需独立刚体'};
const humanRules={分类:'先核实实物如何工作、哪些实例属于这个名字，再判断可否做类型、目录或筛选属性。共享按动或拔帽动作只能提示对照。',
 范围:'日常用途和刚性先单独判断。笔盖或柜门可独立运动，同时随整件交付。',
 'Q 映射':'打开实体页面，查标签、定义和上位关系。缺外部证据时选待查证。',
 去重:'先比较真实物品身份，再逐项对照几何、机构、部件、交互与视觉设计。品牌、颜色、墨水和 Q 的差异只供查找线索。',
 Spec:'确认几何、尺寸、活动部件和交互可落地。说明缺项的位置，避免沿用旧版本意见。'};
let actor='',secret='',items=[],selected=null,card=null,dirty=false;
function el(tag,parent,text,css) {
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(css)n.className=css;
  parent.append(n);return n;
}
function say(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
async function api(url,body,ownerKey){
  const headers={'x-reviewer':encodeURIComponent(actor),'x-holdout-key':secret};
  if(ownerKey)headers['x-policy-owner-key']=ownerKey;
  if(body!==undefined)headers['content-type']='application/json';
  const res=await fetch(url,{headers,method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body)});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error);
  return data;
}
async function renderPolicies(){
  const host=$('policy-list');
  try{
    const cards=await api('/api/policies');
    host.replaceChildren();
    for(const c of cards){
      const box=el('section',host,undefined,'fact'), last=c.events.at(-1);
      el('h3',box,c.question);
      for(const value of [c.facts,c.gap,'建议　'+c.recommendation,'适用范围　'+c.scope,
        '例外　'+c.exceptions,'例子　'+c.examples.join('、'),'资料位置　'+c.source])el('p',box,value);
      if(last?.status==='approved'){el('p',box,'已批准　'+last.payload.rule_text);continue;}
      if(last?.status==='submitted')el('p',box,'已提交待批准');
      const choice=field(box,'政策选择','choice',Object.fromEntries(c.options.map(x=>[x,x])),last?.payload.rule_text);
      const note=el('input',el('label',box,'备注（可选） '));note.value=last?.payload.note??'';
      const key=el('input',el('label',box,'批准密钥 '));key.type='password';
      for(const [status,label] of Object.entries({draft:'保存草稿',submitted:'提交政策',approved:'批准规则'})){
        const btn=el('button',box,label);btn.type='button';
        btn.onclick=async()=>{
          try{await api('/api/policies',{policy_id:c.id,card_hash:c.card_hash,policy_hash:c.policy_hash,
            revision:last?.revision??0,status,choice:choice.value,note:note.value},status==='approved'?key.value:undefined);
          say('政策记录已保存');await renderPolicies();}catch(e){say(e.message,true);}
        };
      }
    }
  }catch(e){say(e.message,true);}
}
$('policies').ontoggle=()=>{if($('policies').open)renderPolicies();};
const url=(route,id)=>'/api/'+route+'?id='+encodeURIComponent(id);
function options(select,values,empty='全部'){
  select.replaceChildren();
  if(empty!==null)el('option',select,empty).value='';
  for(const [id,title] of Object.entries(values))el('option',select,title).value=id;
}
function field(parent,label,name,values,value,empty='请选择'){
  const labelNode=el('label',parent,label);
  const select=el('select',labelNode);select.name=name;
  options(select,values,empty);select.value=value??'';
  return select;
}
function collapse(parent,title){
  const d=el('details',parent);el('summary',d,title);return d;
}
function link(parent,source,text){
  if(!source)return;
  const a=el('a',parent,text);a.href=source;a.target='_blank';a.rel='noopener noreferrer';
}
function filtered(){
  const q=$('search').value.trim().toLowerCase(), status=$('status').value;
  return items.filter(c=>(!$('type').value||c.type===$('type').value)&&(! $('split').value||c.split===$('split').value)&&
    (!$('risk').value||c.risk===$('risk').value)&&(!status||(status==='dispute'?c.dispute:c.status===status))&&
    (!q||(c.title+' '+c.path+' '+c.id).toLowerCase().includes(q)));
}
async function refresh(initial=false){
  const data=await api('/api/list');
  items=data.items;
  $('version').textContent='规则 '+data.version+' · 快照 '+data.snapshot+(data.blind?' · 已开放盲测':' · 开发集 70 / 总集 100');
  if(initial){
    options($('type'),typeNames);options($('split'),data.blind?stages:{definition:stages.definition,calibration:stages.calibration});
    options($('risk'),risks);options($('status'),states);
  }
  const counts={'可审核案例':items.length,'已提交':items.filter(c=>['submitted','finalized'].includes(c.status)).length,
    '待审核':items.filter(c=>['unreviewed','draft'].includes(c.status)).length,
    '争议':items.filter(c=>c.dispute).length,'待补证':items.filter(c=>c.status==='needs_evidence').length};
  $('metrics').replaceChildren();
  for(const [label,count] of Object.entries(counts)){
    const m=el('div',$('metrics'),undefined,'metric');el('strong',m,count);el('span',m,label);
  }
  return data.last;
}
function browse(){
  const list=filtered();
  const menu=$('case-list');
  options(menu,Object.fromEntries(list.map(c=>[c.id,c.title+' · '+states[c.status]])),null);
  menu.value=selected?.id??'';
  const n=list.findIndex(c=>c.id===selected?.id);
  $('prev').disabled=n<=0;
  $('next').disabled=n<0||n>=list.length-1;
  return list;
}
function allowLeave(){return !dirty||confirm('本次编辑还没有保存。继续切换案例？');}
async function load(id){
  if(!id){$('case').textContent='没有符合条件的案例。';selected=null;card=null;browse();return;}
  const choice=items.find(x=>x.id===id);
  const details=await api(url('case',id));
  selected=choice;card=details;dirty=false;browse();draw();
  await api(url('progress',id),{});
}
function radioChoices(form,body,name,values,value){
  const wrap=el('div',body,undefined,'choices');
  for(const v of values){
    const label=el('label',wrap);
    const input=el('input',label);input.type='radio';input.name=name;input.value=v;input.checked=v===value;
    el('span',label,' '+names[v]);
  }
  return form.elements.namedItem(name);
}
function renderMarkdown(out,text){
  const m=/^\s*[-*]\s+(.+)$|^\s*\d+[.)]\s+(.+)$/.exec(text);
  if(m){const numbered=Boolean(m[2]),tag=numbered?'OL':'UL';
    const list=out.lastElementChild?.tagName===tag?out.lastElementChild:el(numbered?'ol':'ul',out);
    out=el('li',list);text=m[1]??m[2];
  } else out=el('p',out);
  for(const [i,t] of text.split(/\*\*(.+?)\*\*/).entries()) el(i%2?'strong':'span',out,t);
}
function taxonomyOverview(host,data){
  const t=data.taxonomy;
  const box=el('section',host,undefined,'fact');
  el('h3',box,'现实定义');
  el('p',box,t.definition);
  el('p',box,t.definitionSource,'muted');
  if(t.parent)el('p',box,'上一级　'+t.parent);
  if(t.children.length)el('p',box,'当前子类　'+t.children.join('、')+(t.childCount>t.children.length?' 等 '+t.childCount+' 项':''));
  el('p',box,'需对照的类别　'+(t.overlaps.join('、')||'当前未登记重叠线索'));
  const examples=el('details',box);
  examples.open=t.designs.length>0;
  el('summary',examples,'典型实物设计');
  if(!t.designs.length)el('p',examples,'当前卡片缺少关联实物样本。');
  function showDesign(parent,d){
    const row=el('p',parent);
    if(d.url)link(row,d.url,d.title);else el('strong',row,d.title);
    el('span',row,'　'+d.fact);
  }
  for(const d of t.designs.slice(0,2))showDesign(examples,d);
  if(t.designs.length>2){
    const more=el('details',examples);
    el('summary',more,'其余 '+(t.designs.length-2)+' 个实物');
    for(const d of t.designs.slice(2))showDesign(more,d);
  }
  const impact=el('details',box);
  impact.open=true;
  el('summary',impact,'合并或降为款式前要核对的影响');
  el('p',impact,`当前子树涉及 ${t.impact.nodes} 个分类节点、${t.impact.assets} 条资产和 ${t.impact.specs} 份 Spec 版本。`);
  el('p',impact,'合并时核对目标主归属、交叉样本、旧名与原 Q 的追溯。降为款式时核对归属类型，以及哪些设计值得各自建模。也可为目标类型保留筛选属性。');
}
function comparisonFacts(host,comparison){
  if(!comparison){el('p',host,'当前资产暂无可提取的 Spec 版本。','muted');return;}
  const details=el('details',host);
  el('summary',details,'可比较特征 · 版本 '+comparison.version);
  for(const [key,label] of Object.entries({geometry:'主要几何',mechanism:'机构',moving_parts:'可动部件',interactions:'主要交互',visual_design:'视觉设计'})){
    const evidence=comparison[key].excerpts[0];
    el('p',details,label+'　'+(evidence?'第 '+evidence.line+' 行 · '+evidence.text:'待补证'));
  }
  for(const source of comparison.sources.items.slice(0,3)){
    const row=el('p',details);
    link(row,source.url,source.model||'打开实物资料');
    el('span',row,source.state==='historically_verified'?' · 历史核验记录':' · 引用待核对');
  }
}
function draw(){
  const host=$('case');host.replaceChildren();
  const data=card, p=data.saved?.payload??{};
  el('h2',host,selected.title);
  el('p',host,selected.path+' · '+stages[selected.split]+' · '+states[data.saved?.status??'unreviewed'],'muted');
  el('p',host,data.question,'question');
  el('p',host,data.why);
  if(data.evidence_draft_version)el('p',host,'证据与规则草案 '+data.evidence_draft_version+' · 待人工批准','muted');
  if(data.taxonomy)taxonomyOverview(host,data);
  const overview=el('div',host,undefined,'comparison');
  for(const context of data.taxonomy?[]:data.contexts){
    const item=el('div',overview,undefined,'fact');
    if(data.contexts.length>1)el('h3',item,context.title);
    el('p',item,data.contexts.length>1?context.path:context.definition);
    if(context.feature)el('p',item,context.feature);
    if(data.task==='范围'){
      let traits={};
      try{traits=JSON.parse(context.materials??'{}')??{};}catch{}
      el('p',item,[['用途',traits.usage],['材料',traits.material],['交互',traits.interaction]]
        .map(([k,v])=>k+'：'+({daily:'日常',industrial:'工业',rigid:'刚性','rigid_minor_soft':'硬质带少量软件',flexible:'柔性',deformation:'依赖形变'}[v]??'待核')).join('　'),'facts-meta');
    }
    for(const n of context.notes.slice(0,data.contexts.length>1?3:1)) renderMarkdown(item,n.text);
    if(['去重','Spec'].includes(data.task))comparisonFacts(item,context.comparison);
  }
  const form=el('form',host);
  const choice=el('fieldset',form);el('legend',choice,'填写你的判断');
  if(data.task==='范围'){
    const group=el('div',choice,undefined,'scope-grid');
    for(const [k,vs] of Object.entries(data.scopeOptions))field(group,scopeLabels[k],k,
      Object.fromEntries(vs.map(v=>[v,names[v]])),p[k]);
  } else radioChoices(form,choice,'action',data.actions,p.action);
  if(data.task==='分类'){
    const group=el('div',choice);const search=el('input',group);search.placeholder='搜索真实目标类别';
    search.setAttribute('aria-label','搜索真实目标类别');
    const select=field(group,'目标类别 ','target_category_id',p.target_category_id?
      {[p.target_category_id]:p.target_label??p.target_category_id}:{},p.target_category_id);
    const placement=field(group,'细化方式 ','placement_kind',{variant:'作为具体款式',attribute:'保留为筛选属性'},p.placement_kind??'variant');
    const preview=el('p',choice,undefined,'muted');
    function relation(){
      const v=form.elements.action.value;
      group.hidden=!['move','merge','subtype'].includes(v);
      placement.parentElement.hidden=v!=='subtype';
      placement.disabled=v!=='subtype';
      select.disabled=group.hidden;
      if(group.hidden){preview.textContent='';return;}
      const target=select.selectedOptions[0]?.textContent;
      preview.textContent=select.value?selected.title+({
        move:' 将挂到 ',merge:' 将并入 ',subtype:placement.value==='attribute'?' 将作为这个类型的筛选属性　':' 将作为这个类型下的款式　'
      })[v]+target:'选择目标后显示关系预览';
      if(v==='subtype'&&!select.value)preview.textContent+='。若仍在查找，可先保存草稿。';
    }
    let timer,epoch=0;
    search.oninput=()=>{clearTimeout(timer);const stamp=++epoch;timer=setTimeout(async()=>{
      try{const list=await api('/api/targets?q='+encodeURIComponent(search.value));
        if(stamp===epoch){options(select,Object.fromEntries(list.map(x=>[x.id,x.name+(x.parent?' · '+x.parent:'')])),'选择目标');relation();}
      }catch(e){say(e.message,true);}
    },180);};
    form.addEventListener('change',relation);relation();
  } else if(data.task==='Q 映射'){
    field(choice,'对照的编号 ','qcode',Object.fromEntries(data.options.map(q=>[q.code,q.code+' · '+q.label])),p.qcode);
    for(const q of data.options){
      const d=el('p',choice,undefined,'muted');link(d,q.url,q.code+' '+q.label);
      el('span',d,'　'+q.origins.join(' / ')+' · '+q.description+' · '+q.proof);
    }
    if(!data.options.length)el('p',choice,'卡片暂无候选实体。请记录需要查证的内容。');
  } else if(data.task==='去重'){
    const canonical=field(choice,'保留哪条为主资产 ', 'canonical_asset_id',
      Object.fromEntries(data.contexts.map(c=>[c.asset_id,c.title])),p.canonical_asset_id);
    const update=()=>canonical.parentElement.hidden=form.elements.action.value!=='same';
    form.addEventListener('change',update);update();
    const compare=el('label',choice,'已核对的相同点与不同点（可选）');
    const observations=el('textarea',compare);observations.name='observations';observations.value=p.observations??'';
  } else if(data.spec){
    el('p',choice,'规格版本 '+data.spec.version+' · 本次判断绑定该版本','muted');
    const missing=Object.entries(data.spec.grouped).filter(([,v])=>!v.length).map(([k])=>k);
    if(missing.length||data.spec.errors.length)
      el('p',choice,'复核提示：'+[...data.spec.errors,...missing.map(k=>'未自动定位'+k)].join('；'),'muted');
    field(choice,'问题段落（可选） ','paragraph_id',Object.fromEntries(data.spec.sections.map(s=>
      [s.id,s.heading+' · '+s.text.slice(0,54)])),p.paragraph_id,'整份规格');
    const detail=collapse(form,'阅读规格正文与建模要点');
    const jump=el('p',detail,undefined,'facts-meta');
    for(const [name,ids] of Object.entries(data.spec.grouped)){
      for(const id of ids.slice(0,1)){const a=el('a',jump,name+'　');a.href='#'+id;}
    }
    const doc=el('div',detail,undefined,'spec-body');
    let heading='';
    for(const s of data.spec.sections){
      if(heading!==s.heading){heading=s.heading;el('h3',doc,heading);}
      const line=el('div',doc);line.id=s.id;renderMarkdown(line,s.text);
    }
  }
  const reasonLabel=el('label',form,'理由或待查证问题');
  const reason=el('textarea',reasonLabel);reason.name='reason';reason.maxLength=12000;reason.value=p.reason??'';
  const sourceDetails=collapse(form,'证据 · 选择支持判断的材料');
  const sourceList=el('div',sourceDetails,undefined,'sources');
  for(const s of data.sources){
    const label=el('label',sourceList);
    const cb=el('input',label);cb.type='checkbox';cb.name='evidence_ids';cb.value=s.id;
    cb.checked=(p.evidence_ids??[]).includes(s.id);
    el('span',label,' '+s.title+' · '+s.status+(s.note?' · '+s.note:''));
    link(label,s.url,' 打开来源');
  }
  const extraLabel=el('label',sourceDetails,'补充证据链接（可选） ');
  const extra=el('input',extraLabel);extra.name='additional_evidence_url';extra.type='url';extra.value=p.additional_evidence_url??'';
  const buttons=el('div',form,undefined,'actions');
  const toolbar=[['draft','保存草稿'],['submitted','提交人工初判'],['needs_evidence','标记待查证']];
  if(['submitted','finalized'].includes(data.saved?.status))toolbar.push(['finalized','定稿人工标注']);
  for(const [status,label] of toolbar){
    const b=el('button',buttons,label,status==='submitted'?'primary':undefined);b.type='button';
    b.onclick=()=>save(form,status);
  }
  form.onsubmit=e=>{e.preventDefault();save(form,'submitted');};
  form.oninput=()=>{dirty=true;};
  const rule=collapse(host,'这条规则怎么判断');
  el('p',rule,humanRules[data.task]);
  if(['submitted','finalized'].includes(data.saved?.status)){
    const agent=collapse(host,'查看独立初判后的 Agent 复核（可选）');
    agent.ontoggle=async()=>{if(!agent.open||agent.children.length>1)return;
      try{
        const list=await api(url('agent',selected.id));
        if(!list.length)el('p',agent,'这张卡没有既有 Agent 意见。');
        for(const o of list)el('p',agent,o.role+' · '+(names[o.decision]??o.decision)+' · Agent 建议，待人工审核。'+o.rationale);
        if(new Set(list.map(o=>o.decision)).size>1)el('p',agent,'当前 Agent 意见有分歧。');
      }catch(e){el('p',agent,e.message);}
    };
  }
  const tech=collapse(host,'技术详情');
  tech.ontoggle=async()=>{if(!tech.open||tech.children.length>1)return;
    try{el('pre',tech,JSON.stringify(await api(url('details',selected.id)),null,2));}
    catch(e){el('p',tech,e.message);}
  };
}
async function save(form,status){
  try{
    const f=new FormData(form),p=Object.fromEntries(f);
    p.evidence_ids=f.getAll('evidence_ids');
    if(form.elements.target_category_id?.value)p.target_label=form.elements.target_category_id.selectedOptions[0]?.textContent;
    if(card.task==='范围')p.action=p.project_scope;
    if(status==='needs_evidence')p.action=card.task==='去重'?'uncertain':'pending';
    card.saved=await api(url('save',selected.id),{status,payload:p,base_revision:card.saved?.revision??0});
    dirty=false;await refresh();selected=items.find(c=>c.id===selected.id);browse();draw();
    say(states[status]+'已写入审核账本 · 第 '+card.saved.revision+' 次保存');
  }catch(e){say(e.message,true);if(!fEvidence(form))form.querySelector('details:last-of-type').open=true;}
}
function fEvidence(form){return new FormData(form).getAll('evidence_ids').length;}
async function nav(id){if(!allowLeave()){browse();return;}try{await load(id);say('');}catch(e){say(e.message,true);}}
for(const id of ['type','split','risk','status','search'])$(id).oninput=async()=>{
  const list=filtered();
  if(!list.some(c=>c.id===selected?.id))await nav(list[0]?.id);else browse();
};
$('case-list').onchange=()=>nav($('case-list').value);
function step(n){const list=filtered(),i=list.findIndex(c=>c.id===selected?.id);if(list[i+n])void nav(list[i+n].id);}
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
document.addEventListener('keydown',e=>{
  if(!card)return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();void save($('case').querySelector('form'),'draft');}
  if(!e.ctrlKey&&e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();step(e.key==='ArrowLeft'?-1:1);}
});
$('export').onclick=async()=>{try{
  const data=await api('/api/export');
  const object=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=el('a',document.body);a.href=object;a.download='审核记录.json';a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(object),1000);say('审核记录已导出');
}catch(e){say(e.message,true);}};
$('login-form').onsubmit=async e=>{
  e.preventDefault();actor=$('reviewer').value.trim();secret=$('blind-key').value;
  try{
    const last=await refresh(true);localStorage.setItem('review-workbench-reviewer',actor);
    await load((items.some(c=>c.id===last)?last:items[0]?.id));
    $('login').hidden=true;$('workspace').hidden=false;$('export').hidden=false;say('');
  }catch(error){say(error.message,true);}
};
$('reviewer').value=localStorage.getItem('review-workbench-reviewer')??'';
