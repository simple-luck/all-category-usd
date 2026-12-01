import {loadSpecReference} from './spec-reference.mjs';
import {parseDedupTag} from './dedup-tag.mjs';
import {digest, freezeCase, loadPolicyManifest} from '../../tools/shared/audit-contract.mjs';
import {actions} from '../../tools/shared/audit-gold.mjs';
import {check, validQ} from '../../tools/shared/legacy.mjs';
import {dimensions, normalize, parseSpec} from '../../tools/shared/policy.mjs';

const questions = {
  CATEGORY_SEMANTICS: '该目录的物品边界和相邻目录有何区别？如需迁移，请给出目标和依据。',
  SCOPE_BOUNDARY: '该款是否为可独立计数的日常物品？哪些证据支持用途、刚性主体及交互？',
  QCODE_VALIDITY: '请核对候选 Q 的实体及其与物品的语义关系，说明可复核的依据。',
  ASSET_DEDUP_VARIANT: '对照实物身份、结构和交互，判断这两款的关系并引用来源。',
  SPEC_QA: '根据所给版本的正文、原始来源和物理约束，判断是否足以建模。',
};
const strata = ['typical', 'boundary', 'counterexample', 'pending'];
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const strings = values => [...new Set(values.filter(value => typeof value === 'string' && value.trim()))].sort();

// Only original observations and source locations enter the blind packet. In particular,
// controlled JSON files may also contain production decisions or historical annotations.
function sourceFor(row, files) {
  let excerpts = [row.excerpt];
  const bytes = files.get(row.controlled_ref);
  if (bytes && row.controlled_ref.endsWith('.json')) {
    const document = JSON.parse(bytes);
    if (Array.isArray(document?.observations)) excerpts.push(...document.observations);
    excerpts.push(document?.excerpt);
  } else if (bytes && /\.(md|txt)$/i.test(row.controlled_ref)) {
    excerpts.push(bytes.subarray(0,4000).toString('utf8'));
  }
  return {
    id:row.id, url:row.source_uri ?? row.url ?? null, locator:row.locator ?? null,
    retrieved_at:row.retrieved_at, source_kind:row.source_type ?? null, document_id:row.content_sha256,
    controlled_ref:row.controlled_ref ?? null, retrieval_status:bytes ? 'retrieved' : 'unverified',
    excerpts:strings(excerpts).slice(0,8).map(line => line.slice(0,4000)),
  };
}

function assetContext(record) {
  const fields = Object.fromEntries(dimensions.filter(key => typeof record.features?.[key] === 'string')
    .map(key => [key,record.features[key]]));
  return {asset:{id:record.asset_id, title:record.title ?? null, category_id:record.category_id,
    features:fields}};
}

function currentMapping(category, assetId) {
  const deliveries = (category.q_mappings ?? []).filter(row => row.origin === 'delivery');
  // A stores superseding mappings as successive rows; an asset-specific row takes precedence.
  const latest = list => list.reduce((last,row) =>
    !last || (row.id ?? 0) >= (last.id ?? 0) ? row : last, null);
  const mapping = (assetId && latest(deliveries.filter(row => row.asset_id === assetId)))
    || latest(deliveries.filter(row => row.asset_id == null));
  if (!mapping) return validQ(category.approved_qcode) ? category.approved_qcode : null;
  return mapping.verification === 'verified' && validQ(mapping.qcode) ? mapping.qcode : null;
}

const activeRecord = record => !['rejected','excluded','deprecated','duplicate'].includes(record.status);

function entityGroups(assets, specs, evidenceById, latestTags) {
  const parent = new Map(assets.map(row => [row.asset_id, row.asset_id]));
  function group(id) {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root);
    while (id !== root) {
      const next = parent.get(id);
      parent.set(id,root);
      id = next;
    }
    return root;
  }
  const pairs = new Map();
  function pair(left,right) {
    if (left === right) return;
    const ids = [left,right].sort();
    pairs.set(JSON.stringify(ids),ids);
  }
  const representatives = new Map();
  function link(signal,id) {
    if (!representatives.has(signal)) representatives.set(signal,id);
    const first = representatives.get(signal);
    pair(first,id);
    const roots = [group(first),group(id)].sort();
    parent.set(roots[1],roots[0]);
  }
  for (const record of assets) {
    const id = record.asset_id;
    for (const [kind,value] of [['identity',record.identity], ['family',record.product_family]]) {
      if (typeof value === 'string' && normalize(value)) link(kind+':'+normalize(value),id);
    }
    if (record.canonical_id && parent.has(record.canonical_id)) {
      link('canonical:'+record.canonical_id,record.canonical_id);
      link('canonical:'+record.canonical_id,id);
    }
    for (const ref of record.evidence_refs) {
      const source = evidenceById.get(ref);
      for (const key of ['source_uri','content_sha256']) {
        if (source?.[key]) link(key+':'+source[key],id);
      }
    }
  }
  for (const spec of specs) link('spec:'+spec.spec_sha256,spec.asset_id);
  // A shared tag nominates a comparison; it does not establish a shared identity.
  const tagGroups = new Map();
  for (const asset of assets) {
    const entry = latestTags.get(asset.asset_id);
    if (!entry?.key || !activeRecord(asset)) continue;
    if (!tagGroups.has(entry.key)) tagGroups.set(entry.key,[]);
    const members = tagGroups.get(entry.key);
    if (members.length) pair(members[0].asset_id,asset.asset_id);
    members.push({...entry.ref,canonical_id:asset.canonical_id || asset.asset_id});
  }
  // Include comparison controls from the same category. One adjacent pair per object
  // keeps both controls and signal-based pairs bounded, even for a large product family.
  const previous = new Map();
  for (const a of assets) {
    if (previous.has(a.category_id)) pair(previous.get(a.category_id),a.asset_id);
    previous.set(a.category_id,a.asset_id);
  }
  const tagCandidates = [];
  for (const [key,members] of tagGroups) {
    if (new Set(members.map(m => m.canonical_id)).size > 1) tagCandidates.push({key,members});
  }
  return {pairs:[...pairs.values()], groups:new Map(assets.map(a => [a.asset_id,group(a.asset_id)])),tagCandidates};
}

export function buildCases(bundle,{seed='b-development-v1',perTask=20,specReference=loadSpecReference()}={}) {
  check(typeof seed === 'string' && seed.trim() && Number.isSafeInteger(perTask) && perTask>0,
    '抽样需要非空种子和正整数 perTask');
  const {manifest,records,files} = bundle;
  const all = [...records.values()].sort((a,b) => compare(a.record_id,b.record_id));
  const categories = all.filter(r => r.asset_id === null);
  const assets = all.filter(r => r.asset_id !== null && r.spec_version === null);
  const specs = all.filter(r => r.spec_version !== null);
  const specDetails = new Map(), latestTags = new Map();
  for (const spec of specs) {
    const parsed = parseSpec(files.get(spec.markdown_path));
    const expected = currentMapping(records.get('category:'+spec.category_id),spec.asset_id);
    const tag = parseDedupTag(parsed.meta.tag,expected,parsed.meta.qcode);
    specDetails.set(spec.record_id,{parsed,expected,tag});
    const latest = latestTags.get(spec.asset_id);
    if (latest && latest.ref.spec_version >= spec.spec_version) continue;
    const consistent = parsed.errors.length === 0 && parsed.meta.asset_name === spec.asset_id &&
      (!spec.approved_qcode || spec.approved_qcode === expected);
    latestTags.set(spec.asset_id,{
      key:consistent && activeRecord(spec) ? tag.key : null,
      ref:{record_id:spec.record_id,asset_id:spec.asset_id,spec_version:spec.spec_version,
        spec_sha256:spec.spec_sha256,tag:tag.tag}
    });
  }
  const {groups,pairs,tagCandidates} = entityGroups(assets,specs,bundle.evidence,latestTags);
  const sources = new Map([...bundle.evidence.values()].map(row => [row.id,sourceFor(row,files)]));
  const candidates = [];
  const {manifest:policy,policy:rulebook} = loadPolicyManifest();
  function add(task,refs,contexts,tier,diagnostics=[],extra={}) {
    const record_ids = refs.map(r => r.record_id);
    const subjects = refs.filter(r => r.asset_id !== null);
    const subject = subjects.at(-1) ?? refs[0];
    const subject_id = subject.asset_id ?? subject.category_id;
    const spec = subjects.find(r => r.spec_version !== null);
    const evidence = strings(refs.flatMap(r => r.evidence_refs)).map(id => sources.get(id));
    const card = {case_id:task+':'+JSON.stringify(record_ids),task_type:task,subject_id,
      split:'calibration', question:questions[task], contexts,
      ...(task==='SPEC_QA' ? {spec_reference_sha256:specReference.sha256} : {}),
      origin:manifest.origin, production_run_id:manifest.production_run_id, bundle_sha256:bundle.bundleHash,
      db_snapshot_hash:manifest.source_snapshot_sha256, spec_sha256_if_any:spec?.spec_sha256 ?? null};
    const cluster = subjects.length ? strings(subjects.map(r => groups.get(r.asset_id))) : [refs[0].record_id];
    candidates.push({row:{card,evidence,record_ids,diagnostics,...extra}, tier,cluster,
      rank:digest([seed,card.case_id])});
  }
  const node = row => ({id:row.category_id,name:row.name ?? row.title ?? null});
  const qSources = row => (row.q_mappings ?? []).filter(q => q.evidence_url).map(q => ({
    qcode:q.qcode, url:q.evidence_url, label:q.evidence_label ?? null, description:q.evidence_description ?? null,
  }));
  const byParent = new Map();
  for (const c of categories) {
    if (c.parent_id != null) {
      if (!byParent.has(c.parent_id)) byParent.set(c.parent_id,[]);
      byParent.get(c.parent_id).push(c);
    }
  }
  for (const c of categories) {
    const parent = records.get('category:'+c.parent_id);
    // Neighbors are context, not inferred labels. Some small production packs only carry
    // external category IDs; omit unavailable neighbors in those packs.
    const siblings = c.parent_id ? (byParent.get(c.parent_id) ?? []).slice(0,13).filter(r => r !== c).slice(0,12) : [];
    const candidatesQ = strings([c.raw_qcode,c.approved_qcode,...(c.q_mappings ?? []).map(q => q.qcode)]);
    const ctx = {category:node(c), path:parent ? [node(parent)] : [], siblings:siblings.map(node),
      children:(byParent.get(c.category_id) ?? []).slice(0,12).map(node)};
    add('CATEGORY_SEMANTICS',[c],[ctx],c.evidence_refs.length ? 'typical':'pending');
    add('QCODE_VALIDITY',[c],[{category:node(c),candidate_qcodes:candidatesQ,entities:qSources(c)}],
      candidatesQ.length > 1 ? 'boundary' : candidatesQ.length ? 'typical' : 'pending');
  }
  for (const a of assets) {
    const tier = !a.evidence_refs.length ? 'pending' : a.canonical_id ? 'boundary' : 'typical';
    add('SCOPE_BOUNDARY',[a],[assetContext(a)],tier);
  }
  for (const s of specs) {
    const category = records.get('category:'+s.category_id);
    const bytes = files.get(s.markdown_path);
    const {parsed,expected,tag} = specDetails.get(s.record_id);
    const ctx = {asset:{id:s.asset_id},specs:[{version:s.spec_version,sha256:s.spec_sha256,
      markdown:bytes.toString('utf8')}]};
    const specErrors = [...parsed.errors];
    if (parsed.meta.asset_name && parsed.meta.asset_name !== s.asset_id) specErrors.push('正文款式 ID 与记录不符');
    const specDiagnostics = specErrors.map(detail => ({code:'invalid_spec',detail}));
    if (tag.error) specDiagnostics.push({code:'invalid_dedup_tag',detail:tag.error});
    add('SPEC_QA',[s],[ctx],specDiagnostics.length ? 'counterexample' : s.evidence_refs.length ? 'typical':'pending',
      specDiagnostics,{spec_errors:specErrors});
    const presented = strings([s.approved_qcode,parsed.meta.qcode]);
    const mismatch = presented.length > 1 || (expected && presented.some(q => q !== expected));
    const diagnostic = mismatch ? [{code:'qcode_mismatch',
      detail:`款式 ${s.asset_id} v${s.spec_version} 的正文/记录 Q 为 ${presented.join('、')}，当前交付映射为 ${expected ?? '未提供'}。`}] : [];
    add('QCODE_VALIDITY',[category,s],[{category:node(category),asset:{id:s.asset_id},
      spec_version:s.spec_version, markdown_qcode:parsed.meta.qcode ?? null,
      candidate_qcodes:strings([...presented,s.raw_qcode,expected]),entities:qSources(category)}],
      mismatch ? 'counterexample' : expected ? 'typical' : 'pending',diagnostic);
  }
  for (const ids of pairs) {
    const [a,b] = ids.map(id => records.get('asset:'+id));
    const matching = typeof a.identity === 'string' && normalize(a.identity) &&
      normalize(a.identity) === normalize(b.identity);
    const distinct = [a,b].every(activeRecord) && (a.canonical_id || a.asset_id) !== (b.canonical_id || b.asset_id);
    const unresolved = matching && distinct;
    const diagnostics = unresolved ? [{code:'possible_missed_duplicate',
      detail:'两条仍在使用的款式记录具有相同身份描述且指向不同主款，需要复核。'}] : [];
    const left = latestTags.get(a.asset_id), right = latestTags.get(b.asset_id);
    const contexts = [assetContext(a),assetContext(b)];
    let comparison = {};
    if (distinct && left?.key && left.key === right?.key) {
      const refs = [left.ref,right.ref];
      diagnostics.push({code:'possible_duplicate_tag',
        detail:'同一交付 Q 下两份 Spec 的结构与交互标签相同，请核对实物、机构和尺寸。'});
      contexts.forEach((context,i) => { context.specs = [refs[i]]; });
      comparison = {dedup_tag_key:left.key,spec_refs:refs};
    }
    add('ASSET_DEDUP_VARIANT',[a,b],contexts,
      diagnostics.length ? 'counterexample' : matching || a.category_id === b.category_id ? 'boundary' : 'typical',
      diagnostics,comparison);
  }

  const selected = [], distribution = {};
  for (const task of policy.task_types) {
    const pool = candidates.filter(c => c.row.card.task_type === task);
    const queues = strata.map(tier => pool.filter(c => c.tier === tier).sort((a,b) => compare(a.rank,b.rank)));
    const chosen = [], used = new Set();
    // Rotate across strata. Prefer distinct identity/family/source clusters within each
    // stratum before filling the remaining quota from related subjects.
    for (const distinct of [true,false]) {
      const positions = queues.map(() => 0);
      let progress;
      do {
        progress = false;
        for (const [i,queue] of queues.entries()) {
          while (positions[i] < queue.length && chosen.length < perTask) {
            const entry = queue[positions[i]++];
            if (entry.chosen || (distinct && entry.cluster.some(id => used.has(id)))) continue;
            chosen.push(entry);
            entry.chosen = true;
            entry.cluster.forEach(id => used.add(id));
            progress = true;
            break;
          }
        }
      } while (progress && chosen.length < perTask);
    }
    selected.push(...chosen);
    distribution[task] = {available:pool.length,selected:chosen.length,
      strata:Object.fromEntries(strata.map((tier,i) => [tier,{available:queues[i].length,
        selected:chosen.filter(c => c.tier === tier).length}]))};
  }
  const selectedRows = selected.map(c => ({case_id:c.row.card.case_id,stratum:c.tier,groups:c.cluster}));
  const cases = selected.map(c => c.row);
  const blindCards = cases.map(({card,evidence}) => ({card,evidence,
    binding:freezeCase(card,policy,evidence),allowed_actions:actions[card.task_type],origin:manifest.origin,
    rules:rulebook.rules.filter(rule => rule.task_type === card.task_type)
      .map(({id,applies_when,evidence_requirements}) => ({id,applies_when,evidence_requirements}))}));
  const templates = {};
  for (const lane of ['labeler_1','labeler_2','adjudicator']) {
    templates[lane] = blindCards.map(({card,binding,origin}) => ({case_id:card.case_id,sample_origin:origin,binding,
      reviewer:null,role:lane === 'adjudicator' ? 'adjudicator' : 'labeler',exposure:null,
      answer:{decision:null,target_id:null,rationale:'',facts:[],policy_rule:null,risk:null,
        counterexamples:[],unresolved_questions:[]}}));
  }
  return {cases,blindCards,templates,tagCandidates,sampling:{seed,per_task:perTask,partition:'development',
    grouping:'按实物身份、产品族、已归并款、来源或相同正文哈希分组。按任务和风险层轮换，优先选不同组。',
    distribution, selected:selectedRows, list_sha256:digest(selectedRows)}};
}
