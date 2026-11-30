import {join} from 'node:path';
import {check, rows, write} from './legacy.mjs';

export function quota(db, findings, input, out) {
  const scores = new Map(rows(db, 'SELECT * FROM scores').map(s => [s.category_id, s]));
  const approved = new Map(rows(db, "SELECT id,name FROM category_nodes WHERE kind='object_type' AND status='approved'")
    .map(c => [c.id, c.name]));
  const accepted = new Set(findings.publishable.map(r => r.asset.id));
  const designs = new Set();
  const categories = new Set();
  const plan = input.categories.map(item => {
    const {category_id, floor, target, sources, backlog} = item;
    check(approved.has(category_id) && !categories.has(category_id) &&
      Number.isSafeInteger(floor) && floor >= 0 && Number.isSafeInteger(target) && target >= floor &&
      Array.isArray(sources) && typeof backlog === 'string' && backlog.trim(), '配额输入无效 '+category_id);
    categories.add(category_id);
    for (const source of sources) {
      check(typeof source.design === 'string' && source.design.trim() && !designs.has(source.design) &&
        /^https:\/\//.test(source.url) && source.locator?.trim() && source.difference?.trim(),
      '来源缺少唯一设计标识或实物差异 '+category_id);
      designs.add(source.design);
    }
    const members = findings.evaluated.filter(r => r.asset.primary_category_id === category_id);
    const registered = members.filter(r => !['duplicate','rejected'].includes(r.asset.status) &&
      !r.asset.canonical_id && !r.blockers.includes('跨分类或批次重复待裁定'));
    const evidenceCapacity = sources.length;
    const verifiedCapacity = registered.filter(r => r.asset.status === 'candidate_approved' && r.verified.length &&
      !r.blockers.includes('缺少核验来源、实物身份或款式差异')).length;
    return {category_id, name: approved.get(category_id), score: scores.get(category_id) ?? null, floor, target,
      public_evidence_capacity: evidenceCapacity,
      public_evidence_gap: Math.max(0, target - evidenceCapacity),
      registered_unique: registered.length, accepted: registered.filter(r => accepted.has(r.asset.id)).length,
      verified_capacity_in_db: verifiedCapacity,
      unallocated: Math.max(0, target - verifiedCapacity), sources, backlog};
  });
  check(input.origin === 'synthetic', '此配额预演只接收明确标记的合成运行输入');
  const report = {origin: input.origin, categories: plan};
  write(join(out, 'quota.json'), JSON.stringify(report, null, 2)+'\n');
  write(join(out, 'quota.md'), [
    '# 小批配额预案', '',
    '评分、下限和目标为试点假设。公开证据容量按可指认结构的设计计数，来源授权及跨历史库存去重待审核。',
    '合成登记、验收和核验容量来自当前隔离库。真实生产已核验量为 0，真实未分配量等于目标。',
    '预演未分配量为目标减去当前隔离库核验容量，下限是覆盖规划值。', '',
    '| 类型 | 评分 | 公开证据容量 | 下限 | 目标 | 合成登记 | 合成验收 | 合成核验容量 | 预演未分配 | 真实未分配 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...plan.map(p => '| '+[p.category_id+' '+p.name,p.score?.value ?? '待评分',p.public_evidence_capacity,p.floor,
      p.target,p.registered_unique,p.accepted,p.verified_capacity_in_db,p.unallocated,p.target].join(' | ')+' |'),
    '', ...plan.flatMap(p => [
      '## '+p.category_id+' '+p.name,'',
      ...(p.score ? ['常见度 '+p.score.frequency+'。操作 '+p.score.interaction+'。建模 '+p.score.feasibility+
        '。款式 '+p.score.diversity+'。'] : []),
      '距目标仍缺 '+p.public_evidence_gap+' 个可指认结构的设计。待办 '+p.backlog,'',
      ...p.sources.map(s => '- '+s.design+' · '+s.difference+' · '+s.locator+'。 [公开来源]('+s.url+')'),''
    ])
  ].join('\n'));
  return report;
}
