import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {check,hash,json,rows,get,run,transaction,write} from './legacy.mjs';
import {findings} from './policy.mjs';
import {csv} from './proposals.mjs';

export function quality(db,out) {
  const f = findings(db);
  const issues = new Map();
  for (const a of f.evaluated) for (const issue of a.blockers) issues.set(issue,(issues.get(issue) ?? 0)+1);
  write(join(out,'quality.md'),['# P4 质量与验收','',...Object.entries(f.counts).map(([k,v]) => '- '+k+' '+v),
    '', '结构错误 '+f.critical.length, ...f.critical.map(e => '- '+e),
    '', '待审或发布阻断（同一款式可出现多次）', ...[...issues].map(([e,n]) => '- '+e+' '+n),''].join('\n'));
  return f;
}
export function duplicateQueue(db,path) {
  const f = findings(db);
  csv(path,f.pairs,['left_id','right_id','reasons','hard','pair_sha256','status']);
  return f.pairs.length;
}
const safeJSON = value => json(value).replaceAll('<','\\u003c').replaceAll('&','\\u0026');
const privateFields = ({original,ordinal,...rest}) => rest;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,c =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function renderSpec(out,{asset,spec},category) {
  const markdown=Buffer.from(spec.markdown).toString('utf8');
  const body=markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/,'');
  const paragraphs=body.trim().split(/\r?\n(?:[ \t]*\r?\n)+/).map(block=>
    block.split(/\r?\n/).map(line=>{
      const heading=/^(#{1,6})\s+(.+)$/.exec(line);
      if (!heading) return escapeHTML(line);
      const level=Math.max(2,heading[1].length);
      return '<h'+level+'>'+escapeHTML(heading[2])+'</h'+level+'>';
    }).join('\n'));
  const id=/^[a-z0-9_][a-z0-9_-]*$/i.test(asset.id) ? asset.id : '~'+Buffer.from(asset.id).toString('base64url');
  const file='specs/'+id+'/v'+spec.version+'.html';
  write(join(out,file),`<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(asset.title)} · 规格</title>
<style>
body{background:#f4f7f5;color:#17302b;font:16px/1.65 system-ui,sans-serif;margin:0}
main{max-width:780px;margin:auto;padding:2rem 1rem}
article,details{background:white;margin:1rem 0;padding:1.25rem;border:1px solid #d8e1dd;border-radius:.5rem}
article,pre{white-space:pre-wrap;overflow-wrap:anywhere} h1,h2,h3{line-height:1.25}
summary{cursor:pointer} a{color:#165943}
</style><main>
<a href="../../index.html#specs">返回规格目录</a>
<h1>${escapeHTML(asset.title)}</h1>
<p>${escapeHTML(category)} · ${escapeHTML(asset.id)} · 版本 ${spec.version}</p>
<article aria-label="规格正文">${paragraphs.join('\n\n')}</article>
<details><summary>查看原始 Markdown</summary><pre>${escapeHTML(markdown)}</pre></details>
</main></html>\n`);
  return file;
}

export function render(db,out) {
  const f = findings(db);
  const categories = rows(db,`SELECT c.*,m.proposed_action,m.proposed_target,m.subtype,m.approved_action,m.approved_target,
    m.approved_subtype,s.value,s.frequency,s.interaction,s.feasibility,s.diversity
    FROM category_nodes c LEFT JOIN category_mappings m ON m.legacy_id=c.id
    LEFT JOIN scores s ON s.category_id=c.id ORDER BY c.ordinal NULLS LAST,c.id`).map(c => {
    const original = JSON.parse(c.original ?? 'null');
    return {...privateFields(c),synonyms:JSON.parse(c.synonyms),legacy_aliases:original?.aliases ?? []};
  });
  const evidence = new Map();
  for (const e of rows(db,'SELECT * FROM evidence ORDER BY id')) {
    if (!evidence.has(e.asset_id)) evidence.set(e.asset_id,[]);
    evidence.get(e.asset_id).push(e);
  }
  const byCategory=new Map(categories.map(c=>[c.id,c]));
  const types=new Set(categories.filter(c=>['object_type','unclassified'].includes(c.kind) &&
    !['excluded','deprecated'].includes(c.status)).map(c=>c.id));
  const covered=new Set();
  const payload = {counts:f.counts,critical:f.critical,categories,
    assets:f.evaluated.map(r => {
      const category=r.asset.primary_category_id ?? r.asset.legacy_leaf_id;
      if (r.hasSpec && types.has(category)) covered.add(category);
      return {...privateFields(r.asset),blockers:r.blockers,
      approved_qcode:r.q?.qcode,version:r.spec?.version,sha256:r.spec?.sha256,review:r.review?.decision,
      spec_path:r.hasSpec ? renderSpec(out,r,byCategory.get(category)?.name ?? '分类待审') : null,
      evidence:evidence.get(r.asset.id) ?? []};
    }),
    components:rows(db,'SELECT * FROM components ORDER BY asset_id,name'),
    pilot:rows(db,'SELECT * FROM pilot_samples ORDER BY batch,category_id'),
    duplicates:f.pairs, q:rows(db,"SELECT * FROM q_mappings ORDER BY id"),
    coverage:{types:types.size,with_specs:covered.size}};
  write(join(out,'snapshot.json'),JSON.stringify(payload,null,2)+'\n');
  const template = readFileSync(new URL('../templates/site.html',import.meta.url),'utf8');
  write(join(out,'index.html'),template.replace('<!-- DATA -->',() => safeJSON(payload)));
  return f.counts;
}
export function pilot(db,seed,report,input) {
  check(Number.isSafeInteger(seed),'seed 必须是整数');
  const f = findings(db);
  const all = f.evaluated;
  const buckets = [
    ['笔',c=>/笔$/.test(c.name)],
    ['椅凳',c=>/^(椅凳|椅子|扶手椅|餐椅|折叠椅|办公椅|课椅)$/.test(c.name)],
    ['杯',c=>/^(杯|杯子|敞口饮水杯|酒杯|吸管杯|学饮杯)$/.test(c.name)],
    ['食品',c=>isFood(c) || /^(食品|食物|水果|蔬菜|汉堡)$/.test(c.name)],
    ['电子或家电',c=>/^(家用微波炉|微波炉|键盘|电子产品|搅拌机)$/.test(c.name)]
  ];
  const nodes = rows(db,'SELECT * FROM category_nodes ORDER BY id');
  const byId = new Map(nodes.map(c => [c.id,c]));
  function isFood(c) {
    const seen = new Set();
    while (c && !seen.has(c.id)) {
      if (c.id === 'C003') return true;
      seen.add(c.id);
      c = byId.get(c.parent_id);
    }
    return false;
  }
  const output = ['# P6 试点','', '抽样种子 '+seed+'。以种子与稳定 ID 的 SHA-256 排序，按对象类型分层。','',
    '| 层 | 历史库存抽查（最多 5 款） | 已批准类别 |','| --- | --- | --- |'];
  for (const [label,matches] of buckets) {
    const candidates = all.filter(r => {
      const node = byId.get(r.asset.primary_category_id ?? r.asset.legacy_leaf_id);
      return node && matches(node);
    })
      .sort((a,b) => hash(seed+':'+a.asset.id).localeCompare(hash(seed+':'+b.asset.id))).slice(0,5);
    const approved = nodes.filter(c => c.kind === 'object_type' && c.status === 'approved' && matches(c));
    output.push('| '+[label,candidates.map(a => a.asset.id).join('、') || '无历史记录',approved.map(c => c.id).join('、') || '待批准'].join(' | ')+' |');
  }
  if (input) transaction(db, () => {
    for (const sample of input) {
      const c = byId.get(sample.category_id);
      check(c?.kind === 'object_type' && c.status === 'approved' && typeof sample.batch === 'string' && sample.batch.trim() &&
        typeof sample.source_scope === 'string' && sample.source_scope.trim() && Number.isFinite(sample.search_minutes) &&
        sample.search_minutes >= 0 && Array.isArray(sample.raw) && sample.raw.length > 0,'试点需要经批准类别及实际调研记录');
      check(new Set(sample.raw.map(r => r.id)).size === sample.raw.length && sample.raw.every(r =>
        typeof r.id === 'string' && r.id.trim() && typeof r.source === 'string' && /^https?:\/\//.test(r.source) &&
        (r.exclusion || all.some(a => a.asset.id === r.id && a.asset.batch === sample.batch &&
          a.asset.primary_category_id === c.id))), '每条样本需要来源和候选记录或排除理由');
      const eligible = sample.raw.filter(r => !r.exclusion && all.some(a =>
        a.asset.id === r.id && a.asset.status === 'candidate_approved' && !a.asset.canonical_id &&
        !a.blockers.includes('跨分类或批次重复待裁定'))).length;
      run(db,`INSERT INTO pilot_samples VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(batch,category_id) DO UPDATE SET
        seed=excluded.seed,source_scope=excluded.source_scope,search_minutes=excluded.search_minutes,
        raw_count=excluded.raw_count,eligible_count=excluded.eligible_count,details=excluded.details`,
      sample.batch,c.id,seed,sample.source_scope,sample.search_minutes,sample.raw.length,eligible,json(sample));
    }
  });
  const samples = rows(db,'SELECT * FROM pilot_samples ORDER BY batch,category_id');
  output.push('', '持久化调研样本 '+samples.length+'。');
  if (!samples.length) output.push('本次完成历史库存抽查。真实试产需记录来源调查并审核候选的范围与差异，交付使用已批准的 Q。');
  for (const s of samples) {
    const members = new Set(JSON.parse(s.details).raw.filter(r => !r.exclusion).map(r => r.id));
    const specCount = all.filter(a => members.has(a.asset.id) && a.hasSpec).length;
    const accepted = f.publishable.filter(a => members.has(a.asset.id)).length;
    output.push('- '+s.batch+' / '+s.category_id+'：调研 '+s.search_minutes+' 分钟，原始 '+s.raw_count+
      '，记录时有效 '+s.eligible_count+'，当前完整规格 '+specCount+'，当前验收 '+accepted);
  }
  output.push('', '当前已验收 '+f.counts.accepted+'，已发布 '+f.counts.published+'。','');
  write(report,output.join('\n'));
  return {sampled:samples.length,...f.counts};
}

export function publish(db,out,dryRun,expectedManifest) {
  return transaction(db, () => {
    const f = findings(db);
    const manifest = f.publishable.map(r => ({
      asset_id:r.asset.id,category_id:r.category.id,qcode:r.q.qcode,relative_path:'specs/'+r.relative,
      sha256:r.spec.sha256,spec_version:r.spec.version,review_id:r.review.id,source_ids:r.verified.map(e => e.id)
    }));
    const blockers = [...f.critical,...f.evaluated.filter(r => r.blockers.length).map(r => [r.asset.id,r.blockers])];
    if (dryRun) return {manifest,blockers,counts:f.counts};
    check(!f.critical.length && manifest.length,'发布阻断：'+(f.critical.join('；') || '无当前经审核的可发布资产'));
    if (expectedManifest !== undefined) check(isDeepStrictEqual(manifest,expectedManifest),
      '当前可发布清单与已核对的预演不一致，重新预演并核对授权范围');
    const target = resolve(out);
    const data = JSON.stringify(manifest,null,2)+'\n';
    const verify = root => {
      const actual = readdirSync(join(root,'specs'),{recursive:true,withFileTypes:true}).filter(f => !f.isDirectory());
      check(actual.length === manifest.length && new Set(manifest.map(r => r.relative_path)).size === manifest.length,
        '规格文件数量与清单不一致');
      for (const r of manifest) check(hash(readFileSync(join(root,r.relative_path))) === r.sha256, '规格文件哈希错误 '+r.relative_path);
      check(readFileSync(join(root,'manifest.json'),'utf8') === data,'发布目录已存在不同清单，指定新目录');
    };
    if (existsSync(target)) verify(target);
    else {
      mkdirSync(dirname(target),{recursive:true});
      const staging = mkdtempSync(target+'.staging-');
      for (const [i,r] of manifest.entries()) write(join(staging,r.relative_path),f.publishable[i].spec.markdown);
      write(join(staging,'manifest.json'),data);
      write(join(staging,'integrity.md'),'# P7 发布对账\n\n清单行数 = 唯一文件数 = 可发布主资产数 = '+manifest.length+'。\n');
      verify(staging);
      renameSync(staging,target);
    }
    for (const r of manifest) run(db,`INSERT INTO publications(asset_id,spec_version,spec_sha256,review_id,qcode,relative_path)
      VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING`,r.asset_id,r.spec_version,r.sha256,r.review_id,r.qcode,r.relative_path.slice(6));
    return {manifest,counts:findings(db).counts};
  });
}
