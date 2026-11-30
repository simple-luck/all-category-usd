import {join} from 'node:path';
import {rows,validQ,write} from './legacy.mjs';
import {csv} from './proposals.mjs';
import {parseSpec} from './policy.mjs';

export function auditQ(db,out) {
  const mappings = rows(db,`SELECT q.qcode,q.origin,q.category_id,c.name AS category_name,q.asset_id,
    q.relation,q.evidence_label,q.evidence_url,q.verification,q.review_id,r.decision AS review_decision
    FROM q_mappings q JOIN category_nodes c ON c.id=q.category_id LEFT JOIN reviews r ON r.id=q.review_id
    ORDER BY q.origin,q.category_id,q.asset_id,q.id`);
  const specs = rows(db,`SELECT a.id,a.title,a.legacy_leaf_id,c.name AS leaf_name,c.legacy_qcode AS node_q,
    json_extract(c.legacy_match,'$.id') AS reference_q,a.legacy_qcode AS asset_legacy_q,
    s.raw_qcode AS stored_q,s.markdown
    FROM assets a LEFT JOIN category_nodes c ON c.id=a.legacy_leaf_id
    JOIN spec_versions s ON s.asset_id=a.id AND s.version=1 WHERE a.ordinal IS NOT NULL ORDER BY a.id`)
    .map(({markdown,...record}) => {
      const q = parseSpec(markdown).meta.qcode;
      const flags = [];
      if (!validQ(q) || q !== record.stored_q || q !== record.asset_legacy_q) flags.push('原稿字段与库记录不一致');
      if (!record.node_q) flags.push('目录 Q 缺失');
      if (record.node_q && q !== record.node_q) flags.push('与目录 Q 不同');
      if (record.reference_q && q !== record.reference_q) flags.push('与参考 Q 不同');
      return {...record,frontmatter_q:q ?? '',flags:flags.join('；')};
    });
  const groups = new Map(), byLeaf = new Map();
  for (const s of specs) {
    if (!groups.has(s.frontmatter_q)) groups.set(s.frontmatter_q,[]);
    groups.get(s.frontmatter_q).push(s);
    if (!byLeaf.has(s.legacy_leaf_id)) byLeaf.set(s.legacy_leaf_id,new Set());
    byLeaf.get(s.legacy_leaf_id).add(s.frontmatter_q);
  }
  const categories = rows(db,`SELECT c.id,json_extract(c.original,'$.name') AS name,
    json_extract(c.original,'$.parent_id') AS parent_id,c.legacy_qcode AS node_q,
    json_extract(c.legacy_match,'$.id') AS reference_q,
    (SELECT count(*) FROM assets a WHERE a.legacy_leaf_id=c.id AND a.stage='prototype') AS prototypes
    FROM category_nodes c WHERE c.ordinal IS NOT NULL ORDER BY c.ordinal`);
  const groupRows = [...groups].sort(([a,x],[b,y]) => y.length-x.length || a.localeCompare(b)).map(([q,items]) => {
    const leaves = new Map(items.map(item => [item.legacy_leaf_id,item.leaf_name]));
    return {qcode:q,spec_count:items.length,legacy_leaf_count:leaves.size,
      legacy_leaves:[...leaves].map(([id,name]) => id+' '+name).join('；'),
      spec_ids:items.map(s=>s.id).join('；')};
  });
  const focus = categories.filter(c => ['C001','C021','C093','C492'].includes(c.id) ||
    ['C021','C093'].includes(c.parent_id) || /搅拌机|搅拌棒/.test(c.name ?? ''))
    .map(c => ({
      ...c, raw_qcodes:[...(byLeaf.get(c.id) ?? [])].join('；'),
      spec_count:specs.filter(s => s.legacy_leaf_id === c.id).length,
      delivery_structure:c.id === 'C001' || c.id === 'C021' ? '上级目录' :
        c.parent_id === 'C021' ? '保留物品类型叶类，款式在叶类下' :
        c.id === 'C093' ? '椅凳终端目录，Q 覆盖另审' :
        c.parent_id === 'C093' ? '按功能与结构作为椅凳款式，边界例外待审' :
        '搅拌机终端目录，台式和手持为款式'
    }));
  const byOrigin = origin => mappings.filter(m => m.origin === origin);
  const delivery = byOrigin('delivery');
  const current = new Map(delivery.map(m => [JSON.stringify([m.category_id,m.asset_id]),m]));
  const approved = [...current.values()].filter(m => m.verification === 'verified' && m.review_decision === 'approved');
  const singleton = groupRows.filter(g => g.spec_count === 1);
  const split = [...byLeaf].filter(([,qs]) => qs.size > 1);
  const categoriesWithQ = byOrigin('legacy_reference').concat(byOrigin('legacy_node'));
  const historical = mappings.filter(m => m.origin.startsWith('legacy_'));
  const unique = records => new Set(records.map(m=>m.qcode).filter(Boolean)).size;
  const mismatch = specs.filter(s => s.flags.includes('不一致'));
  const nodeDiff = specs.filter(s => s.flags.includes('与目录 Q 不同'));
  const refDiff = specs.filter(s => s.flags.includes('与参考 Q 不同'));
  const noNode = specs.filter(s => !s.node_q);
  const shared = groupRows.filter(g => g.spec_count>1).reduce((n,g)=>n+g.spec_count,0);
  const stats = {specs:specs.length,spec_q_groups:groupRows.length,shared_specs:shared,singleton_groups:singleton.length,
    split_legacy_leaves:split.length,approved_delivery_mappings:approved.length,
    approved_asset_mappings:approved.filter(m=>m.asset_id).length};
  const focused = new Map(focus.map(c => [c.id,c]));
  const pen = id => {
    const c = focused.get(id);
    return c ? c.name+' '+c.id+'（目录 '+(c.node_q ?? '暂无 Q')+'，规格 '+c.spec_count+
      '，原稿 '+(c.raw_qcodes || '—')+'）' : id+' 未找到';
  };
  const chairChildren = focus.filter(c => c.parent_id === 'C093');
  const chairQ = new Set(chairChildren.flatMap(c => [c.node_q,c.reference_q]).filter(Boolean)).size;
  const chairSpecs = chairChildren.reduce((n,c)=>n+c.spec_count,0);
  const chairPrototypes = chairChildren.reduce((n,c)=>n+c.prototypes,0);
  const blender = focused.get('C492');
  const portable = specs.some(s => s.id === 'blender_portable') ? '，含一体电机便携搅拌杯' : '';
  const handheld = /手持.{0,4}搅拌|手持式均质|(?:immersion|stick|hand|handheld)_blender/i;
  const handheldSpec = specs.filter(s=>handheld.test(s.title) || handheld.test(s.id));
  const handheldCategories = categories.filter(c=>handheld.test(c.name ?? ''));
  const handheldLabels = handheldCategories.map(c=>c.id+' '+c.name+'（'+
    (c.node_q || c.reference_q ? [c.node_q,c.reference_q].filter(Boolean).join(' / ') : '无目录或参考 Q')+'）');

  csv(join(out,'q_inventory.csv'),mappings,['qcode','origin','category_id','category_name','asset_id','relation',
    'evidence_label','evidence_url','verification','review_id','review_decision']);
  csv(join(out,'spec_q_groups.csv'),groupRows,['qcode','spec_count','legacy_leaf_count','legacy_leaves','spec_ids']);
  csv(join(out,'spec_q_detail.csv'),specs,['id','title','legacy_leaf_id','leaf_name','node_q','reference_q',
    'asset_legacy_q','stored_q','frontmatter_q','flags']);
  csv(join(out,'focus_categories.csv'),focus,['id','name','parent_id','node_q','reference_q','raw_qcodes','spec_count','prototypes','delivery_structure']);
  const report = [
    '# Q 编号与款式分组审计','',
    '读取 SQLite，按历史规格的原稿首版、旧目录 Q 和审批映射分别统计。批准与待审状态以当前审批记录为准。','',
    '| 口径 | 记录数 | 去重 Q 数 |','| --- | ---: | ---: |',
    ...['legacy_node','legacy_reference','legacy_spec'].map(origin => '| '+({
      legacy_node:'目录 Q',legacy_reference:'目录匹配参考 Q',legacy_spec:'原稿 Q（历史档案关联）'
    })[origin]+' | '+byOrigin(origin).length+' | '+unique(byOrigin(origin))+' |'),
    '| 当前批准交付映射 | '+approved.length+' | '+unique(approved)+' |','',
    '目录与参考 Q 合计 '+unique(categoriesWithQ)+' 个不同编号；加入历史原稿后合计 '+unique(historical)+' 个。','',
    ...approved.map(q=>'- 当前交付 Q '+q.category_id+' '+q.category_name+' '+q.qcode+(q.asset_id ? '（'+q.asset_id+'）' : '')+'。'),'',
    '## 有没有每款单给一个 Q','',
    '- '+specs.length+' 份历史规格共 '+groupRows.length+' 个原稿 Q；其中 '+shared+' 份处于共用 Q 的组。按历史叶类分组，存在多个原稿 Q 的叶类 '+split.length+' 个。',
    '- 逐款核准的交付 Q '+stats.approved_asset_mappings+' 条。历史原稿逐款保留 Q 字段，发布时用批准的 Q 映射。',
    ...singleton.map(g => '- 单款原稿组 '+g.qcode+'，'+g.legacy_leaves+'，'+g.spec_ids+'。'),
    ...groupRows.filter(g=>g.legacy_leaf_count>1).map(g=>'- 跨历史叶类共用 '+g.qcode+'，'+g.legacy_leaves+'。'),
    '- '+noNode.length+' 份规格所属目录无节点 Q，'+nodeDiff.length+' 份与非空目录 Q 不同，'+refDiff.length+' 份与非空参考 Q 不同，'+mismatch.length+' 份原稿字段和库中原稿记录不一致。',
    ...nodeDiff.map(s=>'- 目录差异 '+s.id+'，目录 '+s.node_q+'，原稿 '+s.frontmatter_q+'。'),'',
    '## 按确认的目录粒度检查','',
    '| 对象 | 现有 Q 证据 | 待核事项 |','| --- | --- | --- |',
    '| 文具 → C021 笔 → 圆珠笔、蜡笔等类型 → 款式规格 | '+['C059','C072','C066','C063'].map(pen).join('；')+
      '。 | 固定芯石墨铅笔 C063 的目录参考为 '+(focused.get('C063')?.reference_q ?? '—')+'，按叶类核准交付 Q。 |',
    '| 家具 → C093 椅凳 → 款式规格 | C093 历史目录 Q '+(focused.get('C093')?.node_q ?? '缺失')+'。历史直接子类有 '+chairQ+
      ' 个目录或参考 Q，'+chairSpecs+' 份规格、'+chairPrototypes+' 条原型。 | 登高、脚托、长凳等按实际功能复核交付 Q。 |',
    '| 搅拌机 → 台式、手持等款式规格 | C492 匹配参考 '+(blender?.reference_q ?? '—')+'，'+(blender?.spec_count ?? 0)+
      ' 份原稿的 Q 为 '+(blender?.raw_qcodes || '—')+portable+'。手持目录 '+(handheldLabels.join('、') || '无')+
      '，手持规格 '+handheldSpec.length+' 份。 | 台式和手持可共用 '+(approved.find(q=>q.category_id==='C492'&&!q.asset_id)?.qcode ?? '待审的搅拌机 Q')+'。 |','',
    '完整分组见 [spec_q_groups.csv](spec_q_groups.csv)，逐款差异见 [spec_q_detail.csv](spec_q_detail.csv)，重点历史目录见 [focus_categories.csv](focus_categories.csv)，全部 Q 来源见 [q_inventory.csv](q_inventory.csv)。',''
  ];
  write(join(out,'summary.md'),report.join('\n'));
  return stats;
}
