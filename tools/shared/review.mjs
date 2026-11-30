import {check, get, run, rows, transaction, json, hash, validQ, rule} from './legacy.mjs';
import {current, parseSpec, scopeFor, dimensions, duplicates, findings, graphErrors, validSlug, deliveryQ} from './policy.mjs';
import {hasModelingGaps} from './spec-modeling.mjs';

const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const webUrl = value => { try { return ['https:','http:'].includes(new URL(value).protocol); } catch { return false; } };
const approvedType = (db,id) => get(db,"SELECT id FROM category_nodes WHERE id=? AND status='approved' AND kind='object_type'",id);
function addReview(db,d,reviewer,version=null,sha=null) {
  return Number(run(db,`INSERT INTO reviews(subject,subject_id,decision,reviewer,reason,rule_version,spec_version,spec_sha256,details)
    VALUES(?,?,?,?,?,?,?,?,?)`,d.subject,d.id,d.decision,reviewer,d.reason,rule,version,sha,json(d)).lastInsertRowid);
}
export function stage(db,batch,entries) {
  check(nonempty(batch) && Array.isArray(entries) && entries.length, '批次和款式清单必填');
  return transaction(db, () => {
    for (const a of entries) {
      check(validSlug(a.id) && nonempty(a.title) && approvedType(db,a.category), '新候选需要稳定 ID、名称及已批准物品类型');
      check(a.traits?.boundary === 'standalone' && scopeFor(a.traits) === 'in_scope', '范围外或待审候选 '+a.id);
      check(nonempty(a.identity) && nonempty(a.differentiator) && dimensions.some(d => nonempty(a.features?.[d])),
        '缺少可复现的款式差异 '+a.id);
      check(a.evidence?.length && a.evidence.every(e => webUrl(e.url) && nonempty(e.locator)), '来源或定位无效 '+a.id);
      check(a.components === undefined || Array.isArray(a.components) && a.components.every(c =>
        nonempty(c.name) && typeof c.detachable === 'boolean' && typeof c.independent_rigid_body === 'boolean'), '组件说明无效 '+a.id);
      const receipt = json(a);
      const prior = get(db,'SELECT original,batch FROM assets WHERE id=?',a.id);
      check(!prior || prior.original === receipt && prior.batch === batch, '款式 ID 已存在 '+a.id);
      if (prior) continue;
      run(db,`INSERT INTO assets(id,title,primary_category_id,original,stage,traits,batch,identity,features,differentiator,subtype,tags)
        VALUES(?,?,?,?,'candidate',?,?,?,?,?,?,?)`,a.id,a.title,a.category,receipt,json(a.traits),batch,
      a.identity,json(a.features),a.differentiator,a.subtype ?? null,json(a.tags ?? []));
      for (const e of a.evidence) run(db,'INSERT INTO evidence(asset_id,url,model,locator) VALUES(?,?,?,?)',
        a.id,e.url,e.model ?? null,e.locator);
      for (const c of a.components ?? []) run(db,'INSERT INTO components VALUES(?,?,?,?)',
        a.id,c.name,Number(c.detachable),Number(c.independent_rigid_body));
    }
    return entries.length;
  });
}
export function addSpec(db,id,markdown) {
  return transaction(db, () => {
    const a = get(db,'SELECT * FROM assets WHERE id=?',id);
    check(a?.status === 'candidate_approved' && approvedType(db,a.primary_category_id), '仅批准候选可新增规格版本');
    const {meta,errors} = parseSpec(markdown);
    check(!errors.length && meta.asset_name === id, [...errors,'规格 ID 必须匹配 '+id].join('；'));
    check(deliveryQ(db,a)?.qcode === meta.qcode && get(db,'SELECT delivery_category FROM category_nodes WHERE id=?',
      a.primary_category_id)?.delivery_category === meta.category,'新增规格须使用已核准的 Q 和交付词表');
    const sha = hash(markdown), latest = current(db,id);
    if (latest?.sha256 === sha) return latest.version;
    const version = (latest?.version ?? 0)+1;
    run(db,'INSERT INTO spec_versions VALUES(?,?,?,?,?,NULL,NULL)',id,version,markdown,sha,meta.qcode);
    return version;
  });
}
export function review(db,reviewer,decisions) {
  check(nonempty(reviewer) && Array.isArray(decisions) && decisions.length, '指定审查人及非空决定清单');
  return transaction(db, () => decisions.map(d => {
    check(nonempty(d.id) && nonempty(d.reason) && ['approved','rejected','needs_changes'].includes(d.decision), '审查决定不完整');
    const previous = get(db,'SELECT * FROM reviews WHERE subject=? AND subject_id=? ORDER BY id DESC LIMIT 1',d.subject,d.id);
    const repeated = previous?.reviewer === reviewer && previous.details === json(d);
    if (repeated && d.subject !== 'spec') return previous.id;
    const approved = d.decision === 'approved';
    const a = get(db,'SELECT * FROM assets WHERE id=?',d.id);
    let c = get(db,'SELECT * FROM category_nodes WHERE id=?',d.id);
    if (d.subject === 'category') {
      if (!c && approved && d.create === true) {
        check(/^T[0-9]{3,}$/.test(d.id) && nonempty(d.name) && Object.hasOwn(d,'parent_id'), '新增分类需指定 T 编号、名称及父级');
        run(db,"INSERT INTO category_nodes(id,name,parent_id,kind,status) VALUES(?,?,?,'unclassified','needs_review')",
          d.id,d.name,d.parent_id);
        c = get(db,'SELECT * FROM category_nodes WHERE id=?',d.id);
      }
      check(c && (!approved || ['group','object_type','legacy_subtype'].includes(d.kind) &&
        nonempty(d.definition_in) && nonempty(d.definition_out) &&
        (d.kind !== 'object_type' || validSlug(d.delivery_category))), '分类决定需要定义和交付词表');
      const id = addReview(db,d,reviewer);
      run(db,'UPDATE category_nodes SET status=? WHERE id=?',approved ? 'approved' : d.decision === 'rejected' ? 'excluded' : 'needs_review',d.id);
      if (approved) run(db,`UPDATE category_nodes SET kind=?,definition_in=?,definition_out=?,delivery_category=?,
        synonyms=?,parent_id=?,name=? WHERE id=?`,d.kind,d.definition_in,d.definition_out,d.delivery_category ?? null,
      json(d.synonyms ?? []),Object.hasOwn(d,'parent_id') ? d.parent_id : c.parent_id,d.name ?? c.name,d.id);
      check(!graphErrors(db).length, graphErrors(db).join('；'));
      return id;
    }
    if (d.subject === 'category_mapping') {
      check(c && get(db,'SELECT legacy_id FROM category_mappings WHERE legacy_id=?',d.id), '缺少待审原分类');
      if (approved) check(['keep','promote','merge_to_subtype','move','exclude'].includes(d.action) &&
        (d.action === 'exclude' || get(db,"SELECT id FROM category_nodes WHERE id=? AND status='approved'",d.target)) &&
        (d.action !== 'merge_to_subtype' || approvedType(db,d.target) && nonempty(d.subtype)), '选择已批准目标和明确迁移动作');
      const id = addReview(db,d,reviewer);
      run(db,'UPDATE category_mappings SET approved_action=?,approved_target=?,approved_subtype=?,review_id=? WHERE legacy_id=?',
        approved ? d.action : null,approved ? d.target ?? null : null,approved ? d.subtype ?? null : null,id,d.id);
      if (approved && d.action === 'merge_to_subtype' && d.target !== d.id) {
        run(db,"UPDATE category_nodes SET kind='legacy_subtype',status='approved',parent_id=? WHERE id=?",d.target,d.id);
      }
      if (approved && d.action === 'exclude') run(db,"UPDATE category_nodes SET status='excluded' WHERE id=?",d.id);
      check(!graphErrors(db).length, graphErrors(db).join('；'));
      return id;
    }
    if (d.subject === 'qcode') {
      check(d.id === (d.asset_id ? d.category_id+'/'+d.asset_id : d.category_id) && approvedType(db,d.category_id) &&
        (d.asset_id == null || get(db,'SELECT id FROM assets WHERE id=? AND primary_category_id=?',d.asset_id,d.category_id)),
      'Q 审查对象与批准分类不符');
      const url = d.evidence_url;
      check(!approved || validQ(d.qcode) && ['exact','broader','narrower'].includes(d.relation) &&
        (d.asset_id != null || d.relation !== 'narrower') && nonempty(d.evidence_label) &&
        nonempty(d.evidence_description) && webUrl(url) &&
        (d.excluded_subtypes === undefined || d.asset_id == null && Array.isArray(d.excluded_subtypes) &&
          d.excluded_subtypes.every(nonempty)) &&
        new URL(url).hostname === 'www.wikidata.org' && new URL(url).pathname === '/wiki/'+d.qcode,
      'Q 批准需要 Wikidata 实体、标签、释义和匹配关系');
      const id = addReview(db,d,reviewer);
      run(db,`INSERT INTO q_mappings(category_id,asset_id,qcode,origin,relation,evidence_url,evidence_label,
        evidence_description,verification,review_id) VALUES(?,?,?,'delivery',?,?,?,?,?,?)`,
      d.category_id,d.asset_id ?? null,d.qcode ?? null,d.relation ?? 'unknown',url ?? null,
      d.evidence_label ?? null,d.evidence_description ?? null,approved ? 'verified' : 'rejected',id);
      return id;
    }
    if (d.subject === 'distinct') {
      const pair = duplicates(db).find(p => p.left_id+'/'+p.right_id === d.id);
      check(approved && pair && !pair.hard && d.pair_sha256 === pair.pair_sha256,'缺少有效待审重复对或实物身份相同');
      const id = addReview(db,d,reviewer);
      run(db,'INSERT INTO duplicate_decisions VALUES(?,?,?,?) ON CONFLICT DO NOTHING',pair.left_id,pair.right_id,pair.pair_sha256,id);
      return id;
    }
    if (d.subject === 'score') {
      check(approved && approvedType(db,d.id) && Number.isInteger(d.value) && d.value >= 1 && d.value <= 5 &&
        ['frequency','interaction','feasibility','diversity'].every(k => nonempty(d[k])), '已批准类别需要四项评分依据');
      const id = addReview(db,d,reviewer);
      run(db,`INSERT INTO scores VALUES(?,?,?,?,?,?,?) ON CONFLICT(category_id) DO UPDATE SET value=excluded.value,
        frequency=excluded.frequency,interaction=excluded.interaction,feasibility=excluded.feasibility,
        diversity=excluded.diversity,review_id=excluded.review_id`,d.id,d.value,d.frequency,d.interaction,d.feasibility,d.diversity,id);
      return id;
    }
    check(a,'无效资产 '+d.id);
    if (d.subject === 'asset_assignment') {
      check(approved && a.status === 'pending' && approvedType(db,d.category) &&
        (a.legacy_leaf_id === d.category || get(db,`SELECT legacy_id FROM category_mappings
          WHERE legacy_id=? AND approved_target=?`,a.legacy_leaf_id,d.category)) &&
        (d.subtype == null || nonempty(d.subtype)), '待审款式的归属必须符合已批准目录映射');
      const id = addReview(db,d,reviewer);
      run(db,'UPDATE assets SET primary_category_id=?,subtype=? WHERE id=?',d.category,d.subtype ?? null,d.id);
      return id;
    }
    if (d.subject === 'asset') {
      const traits = d.traits ?? JSON.parse(a.traits ?? 'null');
      const features = d.features ?? JSON.parse(a.features ?? 'null');
      const identity = d.identity ?? a.identity, differentiator = d.differentiator ?? a.differentiator;
      const category = d.category ?? a.primary_category_id;
      const verification = d.verified_urls ?? rows(db,'SELECT url FROM evidence WHERE asset_id=? AND verified=1',a.id).map(r => r.url);
      if (approved) {
        check(approvedType(db,category) && scopeFor(traits) === 'in_scope' && nonempty(identity) &&
          nonempty(differentiator) && dimensions.some(k => nonempty(features?.[k])) &&
          verification.length && verification.every(url => get(db,'SELECT id FROM evidence WHERE asset_id=? AND url=?',a.id,url)),
        '批准候选需要范围、类别、差异及核验依据 '+a.id);
        if (a.legacy_leaf_id && a.legacy_leaf_id !== category) {
          check(get(db,'SELECT legacy_id FROM category_mappings WHERE legacy_id=? AND approved_target=?',a.legacy_leaf_id,category)
            || d.explicit_asset_override === true, '历史归属变更需要已核准分类映射或明确逐款例外');
        }
      }
      if (d.canonical_id) check(approved && get(db,"SELECT id FROM assets WHERE id=? AND status NOT IN ('duplicate','rejected')",d.canonical_id),
        '归并需要有效的直接主记录');
      const id = addReview(db,d,reviewer);
      run(db,`UPDATE assets SET primary_category_id=?,scope=?,traits=?,identity=?,features=?,differentiator=?,
        subtype=?,status=?,canonical_id=? WHERE id=?`,approved ? category : a.primary_category_id,
      approved ? 'in_scope' : scopeFor(traits) === 'out_of_scope' ? 'out_of_scope' : 'pending',json(traits),identity,
      json(features),differentiator,d.subtype ?? a.subtype,approved ? d.canonical_id ? 'duplicate' : 'candidate_approved' :
        d.decision === 'rejected' ? 'rejected' : 'pending',d.canonical_id ?? null,d.id);
      if (approved) {
        run(db,'UPDATE evidence SET verified=0 WHERE asset_id=?',a.id);
        for (const url of verification) run(db,'UPDATE evidence SET verified=1 WHERE asset_id=? AND url=?',a.id,url);
      }
      check(!graphErrors(db).length,graphErrors(db).join('；'));
      return id;
    }
    check(d.subject === 'spec','未知审查类型 '+d.subject);
    const spec = current(db,d.id);
    check(spec && d.version === spec.version && d.sha256 === spec.sha256,'必须指定当前版本和哈希');
    if (approved) {
      check(!hasModelingGaps(spec.markdown),'规格仍有建模待核项，补证后提交新版本');
      check(['asset_boundary','brand_free','physics','source_claims'].every(key => d.checks?.[key] === true),
        '规格审批需确认资产边界、去品牌、刚体交互及来源依据');
      const f = findings(db);
      const blockers = [...f.critical,...f.evaluated.find(r => r.asset.id === d.id).preReviewBlockers];
      check(!blockers.length,blockers.join('；'));
    }
    return repeated ? previous.id : addReview(db,d,reviewer,spec.version,spec.sha256);
  }));
}
