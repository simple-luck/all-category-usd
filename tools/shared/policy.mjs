import {rows,get,hash,json,validQ} from './legacy.mjs';

export const dimensions = ['shape','structure','dimensions','material_function','interaction'];
export const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu,'');
export const current = (db,id) => get(db,'SELECT * FROM spec_versions WHERE asset_id=? ORDER BY version DESC LIMIT 1',id);
export const validSlug = value => typeof value === 'string' && /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(value)
  && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(value);
export function parseSpec(markdown) {
  let md;
  try { md = new TextDecoder('utf-8',{fatal:true}).decode(markdown).replace(/\r\n/g,'\n'); }
  catch { return {meta:{},errors:['规格须为 UTF-8']}; }
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(md);
  const meta = {}, errors = [];
  if (!match) return {meta,errors:['frontmatter 缺失']};
  for (const line of match[1].split('\n')) {
    const pair = /^([a-z_]+):[ \t]*(.*?)\s*$/.exec(line);
    if (!pair || Object.hasOwn(meta,pair[1])) { errors.push('frontmatter 字段格式或重复键'); continue; }
    meta[pair[1]] = pair[2].replace(/^(["'])(.*)\1$/,'$2');
  }
  if (!validSlug(meta.asset_name)) errors.push('asset_name 无效');
  if (!['prop','scene'].includes(meta.asset_type)) errors.push('asset_type 无效');
  if (!validSlug(meta.category)) errors.push('category 无效');
  if (!validQ(meta.qcode)) errors.push('qcode 无效');
  const body = match[2].replace(/^(```|~~~).*?\n[\s\S]*?^\1[^\n]*$/gm,'');
  const intro = body.split(/^## /m)[0].replace(/^# .*$/gm,'').trim();
  if (!/^#\s+\S/m.test(body) || intro.length < 12) errors.push('标题或描述正文缺失');
  for (const name of ['交互','关键约束']) {
    const section = new RegExp('^## '+name+'[ \\t]*\\n([\\s\\S]*?)(?=^#{1,2} |(?![\\s\\S]))','m').exec(body);
    if (!section || !/[\p{L}\p{N}]{2}/u.test(section[1])) errors.push('章节缺失或为空 '+name);
  }
  if (/(?:可|能够|支持)(?:真实|实时)?(?:切割|切削|流体仿真|布料变形|书写擦除)/.test(body)) errors.push('正文可能承诺超出刚体仿真的效果');
  return {meta,errors};
}
export function scopeFor(t) {
  if (!t || t.boundary !== 'standalone' || t.independentUse !== true) return t?.boundary === 'part' ? 'out_of_scope' : 'pending';
  if (t.usage === 'industrial' || t.material === 'flexible' && !['food','indoor_potted_plant'].includes(t.exception) ||
    t.interaction === 'deformation' || t.living === 'other') return 'out_of_scope';
  if (t.usage !== 'daily' || t.boundary !== 'standalone' || t.interaction !== 'rigid' ||
    !['none','indoor_potted_plant'].includes(t.living) ||
    !['none','food','indoor_potted_plant'].includes(t.exception) ||
    (t.living === 'indoor_potted_plant') !== (t.exception === 'indoor_potted_plant')) return 'pending';
  if (['food','indoor_potted_plant'].includes(t.exception)) return 'in_scope';
  return ['rigid','rigid_minor_soft'].includes(t.material) ? 'in_scope' : 'pending';
}
const urlKey = url => {
  try { const u = new URL(url); return u.hostname.toLowerCase()+u.pathname.replace(/\/$/,''); }
  catch { return ''; }
};
function signature(a) {
  const features = JSON.parse(a.features ?? 'null');
  return features && !Array.isArray(features) ?
    dimensions.map(d => normalize(features[d])).filter(Boolean).join('|') : '';
}
const ordered = (a,b) => a.id < b.id ? [a,b] : [b,a];
export function duplicates(db) {
  const assets = rows(db,"SELECT * FROM assets WHERE status NOT IN ('rejected','duplicate') ORDER BY id");
  const keys = new Map(), pairs = new Map();
  function index(a, value, reason, hard=false) {
    if (!value) return;
    const key = reason+'\0'+value;
    for (const b of keys.get(key) ?? []) {
      if (a.id === b.id) continue;
      const [left,right] = ordered(a,b);
      const key = json([left.id,right.id]);
      const pair = pairs.get(key) ?? {left_id:left.id,right_id:right.id,reasons:new Set(),hard:false};
      pair.reasons.add(reason);
      pair.hard ||= hard;
      pairs.set(key,pair);
    }
    if (!keys.has(key)) keys.set(key,[]);
    keys.get(key).push(a);
  }
  const evidence = new Map();
  for (const e of rows(db,'SELECT * FROM evidence ORDER BY id')) {
    if (!evidence.has(e.asset_id)) evidence.set(e.asset_id,[]);
    evidence.get(e.asset_id).push(e);
  }
  for (const a of assets) {
    index(a,normalize(a.title),'相同规范标题');
    index(a,normalize(a.identity),'相同实物身份',true);
    index(a,signature(a),'相同结构化差异');
    for (const e of evidence.get(a.id) ?? []) {
      index(a,normalize(e.model),'相同资料型号');
      index(a,urlKey(e.url),'共用来源路径');
    }
  }
  const byId = new Map(assets.map(a => [a.id,a]));
  const decisions = new Set(rows(db,'SELECT * FROM duplicate_decisions').map(r => json([r.left_id,r.right_id,r.pair_sha256])));
  return [...pairs.values()].map(p => {
    const reasons = [...p.reasons].sort().join('、');
    const ids = [p.left_id,p.right_id];
    const pair_sha256 = hash(json([reasons,...ids.map(id => {
      const {title,identity,features,differentiator} = byId.get(id);
      return [title,identity,features,differentiator,evidence.get(id)?.map(e => [e.url,e.model,e.locator])];
    })]));
    const status = !p.hard && decisions.has(json([...ids,pair_sha256])) ? 'distinct_reviewed' : 'pending';
    return {...p,reasons,pair_sha256,status};
  });
}
export function graphErrors(db) {
  const errors = rows(db,'PRAGMA foreign_key_check').map(r => '外键错误 '+r.table+' rowid='+r.rowid+' '+r.parent);
  for (const [table,field] of [['category_nodes','parent_id'],['assets','canonical_id']]) {
    const byId = new Map(rows(db,'SELECT id,'+field+' FROM '+table).map(r => [r.id,r[field]]));
    const visited = new Set();
    for (const id of byId.keys()) {
      const chain = new Set();
      let next = id;
      while (next && !visited.has(next)) {
        if (chain.has(next)) { errors.push(table+' 循环 '+next); break; }
        if (!byId.has(next)) { errors.push(table+' 引用不存在 '+next); break; }
        chain.add(next);
        next = byId.get(next);
      }
      for (const node of chain) visited.add(node);
    }
  }
  return errors;
}
export function deliveryQ(db,a) {
  const select = id => get(db,`SELECT q.*,r.decision,r.details FROM q_mappings q JOIN reviews r ON r.id=q.review_id
    WHERE q.category_id=? AND q.asset_id IS ? AND q.origin='delivery' ORDER BY q.id DESC LIMIT 1`,a.primary_category_id,id);
  const q = select(a.id) ?? select(null);
  const exclusions = q && !q.asset_id ? JSON.parse(q.details).excluded_subtypes : null;
  if (exclusions?.length) {
    const oldName = a.legacy_leaf_id && get(db,"SELECT json_extract(original,'$.name') AS name FROM category_nodes WHERE id=?",a.legacy_leaf_id)?.name;
    if (exclusions.some(label => [a.subtype,oldName].some(name => normalize(name) === normalize(label)))) return null;
  }
  return q?.verification === 'verified' && q.decision === 'approved' && validQ(q.qcode) ? q : null;
}
export function findings(db) {
  const critical = graphErrors(db);
  const pairs = duplicates(db);
  const duplicateIds = new Set(pairs.filter(p => p.status === 'pending').flatMap(p => [p.left_id,p.right_id]));
  const assets = rows(db,'SELECT * FROM assets ORDER BY id');
  const categoryById = new Map(rows(db,'SELECT * FROM category_nodes').map(c => [c.id,c]));
  const specs = new Map(rows(db,`SELECT s.* FROM spec_versions s JOIN
    (SELECT asset_id,max(version) AS version FROM spec_versions GROUP BY asset_id) v USING (asset_id,version)`).map(s => [s.asset_id,s]));
  const specDecisions = new Map(rows(db,"SELECT * FROM reviews WHERE subject='spec' ORDER BY id").map(r => [r.subject_id,r]));
  const evidence = new Map();
  for (const e of rows(db,'SELECT * FROM evidence ORDER BY id')) {
    if (!evidence.has(e.asset_id)) evidence.set(e.asset_id,[]);
    evidence.get(e.asset_id).push(e);
  }
  const evaluated = assets.map(a => {
    const c = categoryById.get(a.primary_category_id), s = specs.get(a.id);
    const review = specDecisions.get(a.id);
    const q = c && deliveryQ(db,a);
    const parsed = s ? parseSpec(s.markdown) : null;
    const errors = parsed ? [...parsed.errors] : ['缺少规格正文'];
    if (s && hash(s.markdown) !== s.sha256) errors.push('规格哈希错误');
    if (parsed && parsed.meta.asset_name !== a.id) errors.push('asset_name 与 ID 不一致');
    if (parsed && parsed.meta.asset_type !== 'prop') errors.push('仅独立日常物品可通过');
    const hasSpec = Boolean(s && parsed && !errors.length);
    const blockers = [...errors];
    if (!c || c.kind !== 'object_type' || c.status !== 'approved') blockers.push('物品类型待批准');
    if (c && parsed && c.delivery_category !== parsed.meta.category) blockers.push('category 与批准词表不一致');
    if (a.scope !== 'in_scope' || scopeFor(JSON.parse(a.traits ?? 'null')) !== 'in_scope') blockers.push('范围待批准或范围外');
    if (a.status !== 'candidate_approved' || a.canonical_id) blockers.push('候选未批准或为别名');
    if (!q || q.qcode !== parsed?.meta.qcode) blockers.push('交付 Q 未核准或与当前原稿不符');
    if (duplicateIds.has(a.id)) blockers.push('跨分类或批次重复待裁定');
    const verified = (evidence.get(a.id) ?? []).filter(e => e.verified);
    if (!verified.length || !a.identity || !signature(a) || !a.differentiator) blockers.push('缺少核验来源、实物身份或款式差异');
    const preReviewBlockers = [...blockers];
    if (review?.decision !== 'approved' || review.spec_version !== s?.version || review.spec_sha256 !== s?.sha256) {
      blockers.push('缺少当前规格版本审批');
    }
    const relative = q && validSlug(parsed?.meta.asset_name) ? q.qcode+'/'+parsed.meta.asset_name+'.md' : null;
    return {asset:a,category:c,spec:s,q,review,verified,hasSpec,blockers,preReviewBlockers,relative};
  });
  const accepted = critical.length ? [] : evaluated.filter(a => !a.blockers.length);
  if (new Set(accepted.map(a => a.relative.toLowerCase())).size !== accepted.length) critical.push('发布路径冲突');
  const publishable = critical.length ? [] : accepted;
  const pubs = new Set(rows(db,'SELECT * FROM publications').map(p => json([p.asset_id,p.spec_version,p.review_id,p.qcode,p.spec_sha256,p.relative_path])));
  const publicationKey = a => json([a.asset.id,a.spec.version,a.review.id,a.q.qcode,a.spec.sha256,a.relative]);
  return {critical,pairs,evaluated,publishable,counts:{
    registered:assets.length,has_spec:evaluated.filter(a => a.hasSpec).length,
    candidate_approved:assets.filter(a => a.status === 'candidate_approved').length,
    accepted:publishable.length,published:publishable.filter(a => pubs.has(publicationKey(a))).length
  }};
}
