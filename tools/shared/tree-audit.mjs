import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {check,rows,verifyPreservation,validQ,write} from './legacy.mjs';
import {csv,scopeSignals} from './proposals.mjs';
import {graphErrors,normalize} from './policy.mjs';

function table(file,fields,keyColumns=1) {
  const input=readFileSync(new URL('../../data/reviews/'+file,import.meta.url),'utf8').trimEnd();
  return new Map(input.split(/\r?\n/).map(line=>{
    const columns=line.split('\t');
    const id=columns.slice(0,keyColumns).join('/');
    const values=columns.slice(keyColumns);
    return [id,Object.fromEntries(fields.map((field,i)=>[field,values[i] ?? '']))];
  }));
}
const specialFields=['action','target','boundary','candidate_q','candidate_relation','evidence_url'];
const functionalSuffix=/^(?:便携|家用|商用|公共|儿童|婴儿|宠物|车载|自行车|桌面|台式|手持|壁挂|落地|立式|手动|电动|自动|通用|固定式|硬壳)/;
const objectCore=name=>{
  const stem=normalize(name).replace(functionalSuffix,'');
  return stem.length>=2 && stem!==normalize(name) ? stem : '';
};
const searchUrl=name=>'https://www.wikidata.org/wiki/Special:Search?search='+encodeURIComponent(name);

export function auditTree(db,out) {
  const preservation=verifyPreservation(db);
  const errors=graphErrors(db);
  check(!errors.length,errors.join('；'));
  const familyRules=table('family_rules.tsv',['boundary']);
  const cases=table('structural_cases.tsv',specialFields);
  const pairRules=table('overlap_cases.tsv',['signal','recommendation'],2);
  const nodes=rows(db,`SELECT c.*,m.approved_action,m.approved_target,
    (SELECT count(*) FROM assets a WHERE a.legacy_leaf_id=c.id) AS legacy_assets,
    (SELECT count(*) FROM assets a WHERE a.primary_category_id=c.id) AS current_assets
    FROM category_nodes c LEFT JOIN category_mappings m ON m.legacy_id=c.id ORDER BY c.id`);
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const children=new Map();
  const currentQ=new Map(rows(db,`SELECT q.category_id,q.qcode,q.verification,r.decision
    FROM q_mappings q JOIN reviews r ON r.id=q.review_id
    WHERE q.origin='delivery' AND q.asset_id IS NULL ORDER BY q.id`).map(q=>[q.category_id,q]));
  const path=n=>n.parent_id ? [...path(byId.get(n.parent_id)),n.name] : [n.name];
  const source=new Map(nodes.map(n=>[n.id,{old:JSON.parse(n.original ?? 'null'),ref:JSON.parse(n.legacy_match ?? 'null')}]));
  const active=n=>!['legacy_subtype'].includes(n.kind) && !['excluded','deprecated'].includes(n.status);
  for (const n of nodes) {
    if (!children.has(n.parent_id)) children.set(n.parent_id,[]);
    children.get(n.parent_id).push(n);
  }
  for (const [id,c] of cases) {
    check(byId.has(id),'专项 ID 不存在 '+id);
    check(!c.candidate_q || validQ(c.candidate_q) && c.evidence_url && c.candidate_relation,'候选 Q 缺少证据 '+id);
  }

  const indexes=new Map(), pairMap=new Map(), overlapCount=new Map();
  function index(key,n,reason,kind) {
    if (!key) return;
    const namespace=kind+'\0'+key;
    if (!indexes.has(namespace)) indexes.set(namespace,[]);
    for (const b of indexes.get(namespace)) {
      if (b.id===n.id) continue;
      const pairKey=b.id+'/'+n.id;
      if (!pairMap.has(pairKey)) pairMap.set(pairKey,{a:b,b:n,signals:new Set()});
      pairMap.get(pairKey).signals.add(reason+' '+key);
    }
    indexes.get(namespace).push(n);
  }
  const leaves=nodes.filter(n=>active(n) && n.kind!=='group');
  const baseNames=new Set(leaves.map(n=>objectCore(n.name)).filter(Boolean));
  for (const n of leaves) {
    const {old,ref}=source.get(n.id);
    const base=normalize(n.name), alias=old?.aliases ?? [];
    for (const label of new Set([base,...alias.map(normalize)])) index(label,n,'名称或旧别名同形','label');
    for (const q of new Set([n.legacy_qcode,ref?.id])) {
      if (validQ(q)) index(q,n,'历史 Q 相同，核关系','q');
    }
    const core=objectCore(n.name) || (baseNames.has(base) ? base : '');
    index(core,n,'去掉用途或机构前缀后同名','core');
  }
  const detectedPairs=pairMap.size;
  for (const [key,r] of pairRules) {
    const ids=key.split('/').sort();
    const [a,b]=ids.map(id=>byId.get(id));
    check(a && b && a.id!==b.id,'专项重叠 ID 不存在或相同 '+key);
    const pairKey=a.id+'/'+b.id;
    const p=pairMap.get(pairKey) ?? {a,b,signals:new Set()};
    p.signals.add(r.signal);
    p.recommendation=r.recommendation;
    pairMap.set(pairKey,p);
  }
  const overlaps=[...pairMap.values()].map(({a,b,signals,recommendation})=>{
    for (const n of [a,b]) overlapCount.set(n.id,(overlapCount.get(n.id) ?? 0)+1);
    return {left:a.id,left_path:path(a).join(' / '),right:b.id,right_path:path(b).join(' / '),
      location:a.parent_id===b.parent_id ? '同组' : '跨组',signals:[...signals].join('；'),
      recommendation:recommendation ?? '对比完整物品、主功能和结构；同物保留一处，专用结构另审',decision:'待审'};
  });

  const storedCandidates=new Map();
  for (const q of rows(db,`SELECT category_id,qcode,evidence_url,evidence_description FROM q_mappings
    WHERE origin='tree_review_candidate' AND verification='unchecked' ORDER BY qcode`)) {
    if (!storedCandidates.has(q.category_id)) storedCandidates.set(q.category_id,[]);
    storedCandidates.get(q.category_id).push(q);
  }
  const audit=nodes.map(n=>{
    const {old,ref}=source.get(n.id);
    const c=cases.get(n.id);
    const stored=storedCandidates.get(n.id) ?? [];
    const candidateQ=c?.candidate_q || stored.map(q=>q.qcode).join('；');
    const candidateRelation=c?.candidate_relation || stored.map(q=>q.evidence_description).join('；');
    const evidenceUrl=c?.evidence_url || stored.map(q=>q.evidence_url).join('；');
    const activeNode=active(n);
    const scoped=scopeSignals.filter(([,re])=>re.test(n.name)).map(([signal])=>signal);
    if (/后视镜|配件|替换|滤芯|组件|刀头/.test(n.name)) scoped.push('完整资产边界');
    const q=currentQ.get(n.id);
    const approved=q?.verification==='verified' && q.decision==='approved' ? q.qcode : '';
    const group=n.kind==='group';
    const family=familyRules.get(n.id)?.boundary ?? familyRules.get(n.parent_id)?.boundary ?? '';
    const qState=approved ? '已有批准 Q' : !activeNode ? '历史或停用，归属另查' : group ? '导航' :
      candidateQ && !candidateRelation.startsWith('反例') ? candidateRelation :
        n.legacy_qcode || ref?.id ? '旧 Q，待实体与边界复核' : '无库内可用候选，待检索';
    const overlaps=overlapCount.get(n.id) ?? 0;
    const action=c?.action ?? (!activeNode ? '归档追溯' : approved ? '沿用当前审批' : group ?
      '按组边界复核' : scoped.length ? '复核范围和边界' : overlaps ? '复核疑似重叠' : '暂保留，复核定义与 Q');
    return {id:n.id,category_path:path(n).join(' / '),parent_id:n.parent_id,kind:n.kind,current_status:n.status,
      current_mapping:n.approved_target,action,suggested_target:c?.target ?? '',reason:c?.boundary ?? family,
      flags:[...scoped,...overlaps ? ['疑似重叠 '+overlaps] : []].join('；'),legacy_asset_count:n.legacy_assets,
      current_asset_count:n.current_assets,legacy_name:old?.name,legacy_node_q:n.legacy_qcode,
      legacy_reference_q:ref?.id,legacy_reference_relation:ref?.relation,legacy_reference_label:ref?.label,
      candidate_q:candidateQ,q_relation:candidateRelation,evidence_url:evidenceUrl,
      approved_q:approved,q_status:qState,review_status:activeNode && !approved ? '待审' : approved ? '已有审批' : '历史'};
  });
  const auditById=new Map(audit.map(a=>[a.id,a]));
  const families=nodes.filter(n=>children.has(n.id)).map(n=>{
    const kids=children.get(n.id);
    const counts=kids.reduce((sum,k)=>sum+Number(auditById.get(k.id).q_status.startsWith('无库内')),0);
    return {id:n.id,path:path(n).join(' / '),child_count:kids.length,active_children:kids.filter(active).length,
      children:kids.map(k=>k.id+' '+k.name).join('；'),missing_candidate_children:counts,
      boundary:familyRules.get(n.id)?.boundary ?? '新增分组，需制定主功能与排除边界',
      review_basis:familyRules.has(n.id) ? '逐组边界意见' : '需补意见'};
  });
  const qQueue=audit.filter(a=>a.review_status==='待审' && a.kind!=='group').map(a=>{
    const name=byId.get(a.id).name;
    return {id:a.id,path:a.category_path,status:a.q_status,legacy_node_q:a.legacy_node_q,
      legacy_reference_q:a.legacy_reference_q,legacy_reference_relation:a.legacy_reference_relation,
      candidate_q:a.candidate_q,candidate_relation:a.q_relation,evidence_url:a.evidence_url,
      function_search:searchUrl(name),fallback:'优先用功能术语及真实产品定义复查。专用对象确实改变安装、机构或操作时再按对象搜索。'};
  });
  const special=audit.filter(a=>cases.has(a.id));
  const counts={...preservation,roots:children.get(null).length,families:families.length,
    family_notes:families.filter(f=>familyRules.has(f.id)).length,overlap_pairs:overlaps.length,
    automated_pairs:detectedPairs,focused_pairs:pairRules.size,
    focus:special.length,q_review:qQueue.length,q_missing:qQueue.filter(q=>q.status.startsWith('无库内')).length};
  csv(join(out,'all_nodes.csv'),audit,Object.keys(audit[0]));
  csv(join(out,'family_review.csv'),families,Object.keys(families[0]));
  csv(join(out,'potential_overlaps.csv'),overlaps,['left','left_path','right','right_path','location','signals','recommendation','decision']);
  csv(join(out,'q_search_queue.csv'),qQueue,['id','path','status','legacy_node_q','legacy_reference_q','legacy_reference_relation',
    'candidate_q','candidate_relation','evidence_url','function_search','fallback']);
  csv(join(out,'specific_proposals.csv'),special,Object.keys(audit[0]));
  write(join(out,'summary.md'),[
    '# 全树分类审查建议','',
    '扫描 '+audit.length+' 个节点、'+counts.roots+' 个顶层分类和 '+counts.families+' 个有子节点分组。'+
      counts.family_notes+' 个分组有逐组边界意见。基线仍为 '+counts.categories+' 个历史分类、'+counts.assets+
      ' 条款式和 '+counts.specs+' 份原稿。','',
    '重叠清单共 '+overlaps.length+' 对，包含 '+detectedPairs+' 对规则触发项和 '+pairRules.size+' 对重点对照，重复记录已合并。'+
      '对照清单记录了可能重复的条目和需要保持区别的边界。'+qQueue.length+' 个现行候选物品类型的 Q 待核，其中 '+counts.q_missing+
      ' 个暂无库内可用候选。旧 Q 和已有审批分列。','',
    '采用功能优先。结构、安装或实际操作发生变化时才考虑细分；同功能同机构的动物、场景、容量等差异进入款式或标签。'+
      'Q 查不到时先扩展功能同义词及外文检索，明确匹配范围，再用有专用结构的物种类别检索。缺证据维持待审。','',
    '## C037 宠物喂饮与储粮专项','',
    '| 旧节点 | 建议 | 可区分的边界 | Q 证据 |','| --- | --- | --- | --- |',
    ...special.filter(a=>a.parent_id==='C037' || a.id==='C037').map(a=>
      '| '+[a.id+' '+byId.get(a.id).name,a.target ?? a.suggested_target,a.reason,
        a.candidate_q ? a.q_relation+' ['+a.candidate_q+']('+a.evidence_url+')' : a.q_relation].join(' | ')+' |'),'',
    '猫犬品名进入标签。若提议设立猫专用类型，应提供确实改变机构和操作的现实产品证据，例如专用识别开启；通用设备兼容猫犬时只归一次。'+
      '自动宠物喂食器和鱼缸喂食器都可对照自动动物喂食器上位类，鱼缸安装与定向落料提供结构区分。[Wikidata 自动动物喂食器](https://www.wikidata.org/wiki/Q4782754)','',
    '## 文件','',
    '- [所有节点逐行审查](all_nodes.csv) 和 [逐组结构与边界](family_review.csv)',
    '- [建议修改的专项条目](specific_proposals.csv) 和 [同组及跨组重叠](potential_overlaps.csv)',
    '- [Q 检索队列](q_search_queue.csv)。线上证据限专项表带链接的条目，其余依据为库中历史字段和规则检查。',''
  ].join('\n'));
  return counts;
}
