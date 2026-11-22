import {join} from 'node:path';
import {get, rows, run, transaction, write, verifyPreservation, json} from './legacy.mjs';
import {deliveryQ} from './policy.mjs';

export const scopeSignals = [
  ['柔性主体', /衣服|毛巾|床单|窗帘|软布包|拖把|鱼护|抄网|卷纸|玩偶|织物|布袋|软包|帐篷|抱枕|网兜|雨衣|围巾/],
  ['食品或包装边界', /食品|牛奶|饮用水|饮料瓶|食品盒|包装/],
  ['附属件边界', /笔盖|杯盖|柜门|门锁|相机镜头|自行车铃|替换件|附件/],
  ['套装边界', /套装|棋盘游戏|麻将|积木|架子鼓/],
  ['日常或专业边界', /托运机|传送转盘|耕耘机|工业|生产线|专业设备/]
];

export function csv(path, records, fields) {
  const escape = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
  write(path,'\uFEFF' + [fields.join(','),...records.map(r => fields.map(k => escape(r[k])).join(','))].join('\r\n')+'\r\n');
}
function suggestion(c) {
  const signals = scopeSignals.filter(([,pattern]) => pattern.test(c.name)).map(([label]) => label);
  if (c.id === 'C021') return ['promote',c.id,null,'笔可作为直接可理解的物品类型，须审核外延与交付 Q','high'];
  if (/^C06[0-9]$|^C059$/.test(c.id)) return ['merge_to_subtype','C021',c.name,'候选子类型，须逐项核准，铅笔、记号笔等可另立类型','medium'];
  if (['C070','C071','C072'].includes(c.id)) return ['review',null,null,'书写工具用途与结构具歧义，审核是否保留独立物品类型','high'];
  if (['C383','C384','C390'].includes(c.id)) return ['review',null,null,'椅子家族同时按扶手、用途和结构划分，待定义椅子粒度与归属顺序','high'];
  if (c.id === 'C492') return ['review',null,null,'台式名称与便携搅拌杯记录冲突，需审核名称、范围和逐款归属','high'];
  if (c.id === 'C178') return ['review',null,null,'三棱比例尺原稿 Q104555 与目录 Q1257896 冲突','high'];
  if (signals.length) return ['review',null,null,signals.join('、')+'，需核对完整物品、主体材质及用途','medium'];
  if (['房门','钳子','剥线钳','压线钳','储物托盘','钥匙托盘'].includes(c.name)) {
    return ['review',null,null,'审核别名、子类型及交叉用途','medium'];
  }
  return ['keep',c.id,null,c.legacy_kind === 'group' ? '暂保留导航层级，审核后再调整' :
    '暂保留旧位置，待验证物品类型、定义和范围','low'];
}
export function propose(db, out, reports) {
  const counts = verifyPreservation(db);
  const categories = rows(db,`SELECT c.*, (SELECT count(*) FROM assets a WHERE a.legacy_leaf_id=c.id) AS asset_count
    FROM category_nodes c WHERE ordinal IS NOT NULL ORDER BY ordinal`);
  const approved = new Map(rows(db,`SELECT m.*,r.reason FROM category_mappings m
    JOIN reviews r ON r.id=m.review_id WHERE r.decision='approved'`).map(m => [m.legacy_id,m]));
  const activeCategories = new Map(categories.map(c => [c.id,c]));
  const proposals = categories.map(c => {
    const original = JSON.parse(c.original);
    const m = approved.get(c.id);
    const [proposed_action,proposed_target,subtype,reason,confidence] = m ?
      [m.approved_action,m.approved_target,m.approved_subtype,m.reason,'approved'] :
      original.parent_id === 'C021' && approved.get('C021')?.approved_action === 'keep' ?
        ['keep',c.id,null,'保留为笔下的物品类型，逐类核验交付 Q','high'] : suggestion({...c,name:original.name});
    return {legacy_id:c.id,name:original.name,old_kind:c.legacy_kind,old_parent:original.parent_id,old_qcode:c.legacy_qcode,
      old_ref_qcode:JSON.parse(c.legacy_match)?.id,proposed_action,proposed_target,subtype,reason,confidence,
      review_status:m ? 'reviewed' : 'pending',asset_count:c.asset_count,
      current_name:c.name,current_kind:c.kind,current_parent:c.parent_id};
  });
  const byId = new Map(proposals.map(c => [c.legacy_id,c]));
  const assets = rows(db,'SELECT * FROM assets WHERE ordinal IS NOT NULL ORDER BY ordinal');
  const byAsset = new Map(assets.map(a => [a.id,a]));
  const mappings = assets.map(a => {
    const p = byId.get(a.legacy_leaf_id);
    return {asset_id:a.id,legacy_leaf_id:a.legacy_leaf_id,proposed_category_id:a.primary_category_id ?? p.proposed_target,
      legacy_spec_qcode:a.legacy_qcode,proposed_qcode:deliveryQ(db,a)?.qcode ?? null,subtype:a.subtype ?? p.subtype,
      reason:p.reason,review_status:a.primary_category_id ? 'reviewed' : 'pending'};
  });
  transaction(db, () => {
    for (const p of proposals) run(db,`INSERT INTO category_mappings
      (legacy_id,proposed_action,proposed_target,subtype,rationale,confidence) VALUES(?,?,?,?,?,?) ON CONFLICT(legacy_id)
      DO UPDATE SET proposed_action=excluded.proposed_action,proposed_target=excluded.proposed_target,
      subtype=excluded.subtype,rationale=excluded.rationale,confidence=excluded.confidence`,
    p.legacy_id,p.proposed_action,p.proposed_target,p.subtype,p.reason,p.confidence);
    for (const a of mappings) run(db,`INSERT INTO asset_mappings VALUES(?,?,?,?) ON CONFLICT(asset_id)
      DO UPDATE SET proposed_category=excluded.proposed_category,proposed_subtype=excluded.proposed_subtype,rationale=excluded.rationale`,
      a.asset_id,a.proposed_category_id,a.subtype,a.reason);
  });
  csv(join(out,'category_migration.csv'),proposals,Object.keys(proposals[0]));
  csv(join(out,'asset_migration.csv'),mappings,Object.keys(mappings[0]));
  const scope = categories.flatMap(c => scopeSignals.filter(([,p]) => p.test(c.name))
    .map(([reason]) => ({category_id:c.id,name:c.name,reason,status:c.status,asset_count:c.asset_count})));
  csv(join(out,'scope_review.csv'),scope,['category_id','name','reason','status','asset_count']);
  const q = proposals.filter(c => c.old_kind === 'leaf' || c.old_qcode || c.old_ref_qcode || c.proposed_action === 'promote')
    .map(c => ({category_id:c.legacy_id,asset_id:'',legacy_node_qcode:c.old_qcode,
      legacy_reference_qcode:c.old_ref_qcode,legacy_spec_qcode:'',reason:c.old_qcode ? '需语义核验' : '缺少目录正式 Q'}));
  for (const a of mappings.filter(a => a.legacy_spec_qcode || byAsset.get(a.asset_id).primary_category_id)) {
    const c = byId.get(a.legacy_leaf_id);
    const mismatch = [c.old_qcode,c.old_ref_qcode].filter(Boolean).some(x => x !== a.legacy_spec_qcode);
    q.push({category_id:c.legacy_id,asset_id:a.asset_id,legacy_node_qcode:c.old_qcode,
      legacy_reference_qcode:c.old_ref_qcode,legacy_spec_qcode:a.legacy_spec_qcode,
      reason:mismatch ? 'Q 冲突' : c.old_qcode ? '需逐款核验' : '缺少目录正式 Q'});
  }
  for (const r of q) {
    const a = byAsset.get(r.asset_id);
    const mapping = get(db,`SELECT qcode,verification FROM q_mappings WHERE category_id=? AND asset_id IS ? AND origin='delivery' ORDER BY id DESC LIMIT 1`,
      r.category_id,r.asset_id || null);
    const effective = a ? deliveryQ(db,a) : mapping?.verification === 'verified' ? mapping : null;
    r.approved_delivery_qcode = effective?.qcode ?? '';
    r.review_status = a?.primary_category_id ? effective ? 'verified' : 'pending' :
      activeCategories.get(r.category_id)?.kind === 'legacy_subtype' ? 'historical' : mapping?.verification ?? 'pending';
    r.current_category_id = a ? a.primary_category_id : approved.get(r.category_id)?.approved_target ?? r.category_id;
    if (a?.primary_category_id && !effective) r.reason = '当前款式交付 Q 待单独核对';
  }
  csv(join(out,'qcode_review.csv'),q,Object.keys(q[0]));
  write(join(out,'tree_proposal.json'),JSON.stringify(proposals.map(p => ({
    id:p.legacy_id,name:p.current_name,before:{name:p.name,parent:p.old_parent,kind:p.old_kind},
    current:{parent:p.current_parent,kind:p.current_kind},
    tentative:{parent:p.proposed_action === 'merge_to_subtype' ? p.proposed_target : p.old_parent,
      kind:p.proposed_action === 'promote' ? 'object_type' :
        p.proposed_action === 'merge_to_subtype' ? 'legacy_subtype' : p.old_kind, status:p.review_status}
  })),null,2)+'\n');
  const totals = ['keep','promote','merge_to_subtype','move','exclude','review'].map(x =>
    '- '+x+' '+proposals.filter(p => p.proposed_action === x).length);
  const affected = mappings.filter(a => a.proposed_category_id !== a.legacy_leaf_id);
  write(join(reports,'migration.md'),[
    '# P2 迁移建议','',...totals,'',
    '涉及变更或待定归属的款式 '+affected.length+'。','',
    '| 款式 | 历史类别 | 建议类别 | 原稿 Q |','| --- | --- | --- | --- |',
    ...affected.map(a => '| '+[a.asset_id,a.legacy_leaf_id,a.proposed_category_id ?? '待审',a.legacy_spec_qcode ?? '—'].join(' | ')+' |'),
    '', '范围信号 '+scope.length+' 行。Q 审查 '+q.length+' 行。所有审批由指定审查人录入。',''
  ].join('\n'));
  return {counts, categoryRows:proposals.length, assetRows:mappings.length, qRows:q.length};
}
export function inventory(db, out) {
  const counts = verifyPreservation(db);
  const s = get(db,'SELECT html_sha256,json_sha256 FROM source_snapshot');
  const sections = ['# P0–P1 盘点及往返核验','',
    'HTML SHA-256 `'+s.html_sha256+'`','',
    '嵌入 JSON SHA-256 `'+s.json_sha256+'`','',
    ...Object.entries(counts).map(([key,value]) => '- '+key+' '+value),'',
    'stage 与正文不一致 0。全部原始记录往返相等，119 份正文逐字节相等。','',
    '| 记录 | 字段 | 出现次数 | 缺省次数 |','| --- | --- | --- | --- |'];
  for (const [label,table] of [['分类','category_nodes'],['款式','assets']]) {
    const originals = rows(db,'SELECT original FROM '+table+' WHERE ordinal IS NOT NULL').map(r => JSON.parse(r.original));
    const fields = [...new Set(originals.flatMap(Object.keys))].sort();
    for (const field of fields) {
      const present = originals.filter(o => Object.hasOwn(o,field)).length;
      sections.push('| '+[label,field,present,originals.length-present].join(' | ')+' |');
    }
  }
  write(out,sections.join('\n')+'\n');
  return counts;
}
