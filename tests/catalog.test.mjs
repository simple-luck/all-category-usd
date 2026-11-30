import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {Script} from 'node:vm';
import {extract,hash,importLegacy,init,legacyView,open,get,rows,run,verifyPreservation} from '../tools/shared/legacy.mjs';
import {propose} from '../tools/shared/proposals.mjs';
import {findings,parseSpec,scopeFor,graphErrors,deliveryQ} from '../tools/shared/policy.mjs';
import {addSpec,stage,review} from '../tools/shared/review.mjs';
import {pilot,publish,render} from '../tools/shared/delivery.mjs';
import {lookup} from '../tools/shared/wikidata.mjs';
import {auditQ} from '../tools/shared/q-audit.mjs';
import {auditTree} from '../tools/shared/tree-audit.mjs';
import {migrateTreeReview} from '../tools/shared/tree-migration.mjs';

const source = readFileSync(new URL('../docs/category_tree (2)(2).html',import.meta.url));
function fixture(t) {
  const db = open(':memory:');
  init(db);
  const base = resolve(tmpdir());
  const out = mkdtempSync(join(base,'asset-catalog-test-'));
  t.after(() => {
    db.close();
    assert.ok(resolve(out).startsWith(join(base,'asset-catalog-test-')) && resolve(out).startsWith(base+sep));
    const clear = dir => {
      for (const entry of readdirSync(dir,{withFileTypes:true})) {
        const path = join(dir,entry.name);
        if (entry.isDirectory()) clear(path);
        else unlinkSync(path);
      }
      rmdirSync(dir);
    };
    clear(out);
  });
  return {db,out};
}
const traits = {boundary:'standalone',independentUse:true,usage:'daily',material:'rigid',
  interaction:'rigid',exception:'none',living:'none'};
const specChecks = {asset_boundary:true,brand_free:true,physics:true,source_claims:true};
const approve = (db,subject,id,details={}) => review(db,'fixture-reviewer',[
  {subject,id,decision:'approved',reason:'隔离测试审批',...(subject==='spec' ? {checks:specChecks} : {}),...details}
])[0];
function category(db,id,name) {
  approve(db,'category',id,{create:true,name,parent_id:null,kind:'object_type',
    definition_in:'完整模型',definition_out:'附属件',delivery_category:'test_category'});
}
function candidate(id,category='T001',extra={}) {
  return {id,category,title:'样本 '+id,identity:'fixture:'+id,traits,features:{structure:'结构 '+id},
    differentiator:'经资料支持的不同结构 '+id,evidence:[{url:'https://example.test/'+id,locator:'图 1'}],...extra};
}
function approveAsset(db,a,extra={}) {
  return approve(db,'asset',a.id,{verified_urls:a.evidence.map(e => e.url),...extra});
}
function approveQ(db,category='T001',qcode='Q1') {
  approve(db,'qcode',category,{category_id:category,qcode,relation:'exact',evidence_label:'fixture',
    evidence_description:'隔离测试实体',evidence_url:'https://www.wikidata.org/wiki/'+qcode});
}
function md(id,description='一件具有稳定形态的刚体物品，可在桌面平放。',q='Q1') {
  return Buffer.from(`---\r\nasset_name: ${id}\r\nasset_type: prop\r\ncategory: test_category\r\nqcode: ${q}\r\n---\r\n\r\n# 样本\r\n\r\n${description}\r\n\r\n## 交互\r\n\r\n抓取并放下。\r\n\r\n## 关键约束\r\n\r\n平底维持稳定。\r\n`);
}
function accept(db,a) {
  const markdown = md(a.id);
  addSpec(db,a.id,markdown);
  return approve(db,'spec',a.id,{version:1,sha256:hash(markdown)});
}
test('P0–P1 原始 HTML、119 份正文、全部字段与第二次导入逐字节往返',t => {
  const {db,out} = fixture(t);
  const raw = join(out,'raw');
  const counts = importLegacy(db,source,raw);
  assert.deepEqual(counts,{categories:1909,groups:214,leaves:1695,assets:135,specs:119,prototypes:16});
  assert.deepEqual(readFileSync(join(raw,'source.html')),source);
  assert.deepEqual(readFileSync(join(raw,'legacy_catalog.json')),extract(source));
  const baseline = JSON.parse(extract(source));
  assert.deepEqual(legacyView(db),baseline);
  for (const a of baseline.items.filter(a => a.stage==='spec')) {
    assert.deepEqual(readFileSync(join(raw,'specs',a.asset_id+'.md')),Buffer.from(a.markdown));
  }
  assert.equal(readdirSync(join(raw,'specs')).length,119);
  assert.deepEqual(importLegacy(db,source,raw),counts);
  const second = open(':memory:');
  try {
    init(second);
    importLegacy(second,Buffer.from('<script type="application/json" id="catalog-data">'+JSON.stringify(legacyView(db))+'</script>'));
    assert.deepEqual(legacyView(second),baseline);
    assert.deepEqual(verifyPreservation(second),counts);
  } finally { second.close(); }
  assert.throws(()=>importLegacy(db,Buffer.concat([source,Buffer.from(' ')]),raw),/归档内容冲突/);
});
test('P0 提取跳过注释和假属性，拒绝重复数据脚本',() => {
  const tag = `<SCRIPT DATA-X=">" type='application/json' id='catalog-data'>\r\n{"中文":1}\r\n</SCRIPT>`;
  const hidden = '<!-- '+tag+' -->';
  assert.equal(extract(Buffer.from(hidden+tag)).toString(),'\r\n{"中文":1}\r\n');
  assert.throws(()=>extract(Buffer.from(tag+tag)),/唯一/);
  assert.throws(()=>extract(Buffer.from('<script data-id="catalog-data"></script>')),/唯一/);
});
test('P2–P3 全量迁移且歧义和 Q 冲突维持待审',t => {
  const {db,out} = fixture(t);
  importLegacy(db,source);
  const p = propose(db,out,out);
  assert.deepEqual([p.categoryRows,p.assetRows,p.qRows],[1909,135,1815]);
  assert.equal(get(db,"SELECT proposed_action FROM category_mappings WHERE legacy_id='C021'").proposed_action,'promote');
  for (const id of ['C070','C071','C072','C383','C384','C390','C492']) {
    assert.equal(get(db,'SELECT proposed_target FROM category_mappings WHERE legacy_id=?',id).proposed_target,null);
  }
  const q = readFileSync(join(out,'qcode_review.csv'),'utf8');
  assert.match(q,/"C178","ruler_triangular_scale","Q1257896","Q1257896","Q104555","Q 冲突","","pending"/);
  assert.equal(get(db,"SELECT count(*) n FROM q_mappings WHERE verification='verified'").n,0);
  assert.equal(get(db,'SELECT count(*) n FROM category_mappings WHERE review_id IS NOT NULL').n,0);
  assert.deepEqual(propose(db,out,out),p);
  assert.deepEqual(findings(db).counts,{registered:135,has_spec:119,candidate_approved:0,accepted:0,published:0});
});
test('Q 审计区分原稿分组、目录参考和已批准交付映射',t => {
  const {db,out} = fixture(t);
  importLegacy(db,source);
  const stats = auditQ(db,out);
  assert.deepEqual(stats,{specs:119,spec_q_groups:17,shared_specs:118,singleton_groups:1,
    split_legacy_leaves:0,approved_delivery_mappings:0,approved_asset_mappings:0});
  const grouped = readFileSync(join(out,'spec_q_groups.csv'),'utf8');
  assert.match(grouped,/"Q501862","10","1","C492 台式搅拌机"/);
  assert.match(grouped,/"Q204984","1","1","C176 量角器","protractor_semicircle"/);
  assert.match(grouped,/"Q104555","3","2"/);
  const detail = readFileSync(join(out,'spec_q_detail.csv'),'utf8');
  assert.match(detail,/"ruler_triangular_scale".*?"Q1257896","Q1257896","Q104555","Q104555","Q104555"/);
  assert.match(readFileSync(join(out,'focus_categories.csv'),'utf8'),/"C1057","登高凳","C093","Q88549777","Q88549777","","0","1"/);
  assert.equal(get(db,'SELECT count(*) n FROM reviews').n,0);
  assert.deepEqual(auditQ(db,out),stats);
});
test('全树审查逐组覆盖，Q 候选仍待审，重复信号不改变主库',t => {
  const {db,out}=fixture(t);
  importLegacy(db,source);
  const result=auditTree(db,out);
  assert.equal(result.categories,1909);
  assert.equal(result.roots,24);
  assert.equal(result.family_notes,result.families);
  assert.ok(result.overlap_pairs>0 && result.q_missing>0);
  const nodes=readFileSync(join(out,'all_nodes.csv'),'utf8');
  assert.equal(nodes.trimEnd().split(/\r?\n/).length,1910);
  const focus=readFileSync(join(out,'specific_proposals.csv'),'utf8');
  assert.match(focus,/"C188".*"Q141974090","仅喷泉式待核"/);
  assert.match(focus,/"C1474".*"Q116754020","Wikimedia Commons 转引，实体直页待核"/);
  assert.match(readFileSync(join(out,'summary.md'),'utf8'),/猫犬品名进入标签/);
  assert.equal(get(db,'SELECT count(*) n FROM reviews').n,0);
  assert.equal(get(db,"SELECT count(*) n FROM q_mappings WHERE origin='delivery'").n,0);
  assert.deepEqual(auditTree(db,out),result);
});
test('审查迁移只重组现行目录，保留历史、Q 审批与款式数量',t => {
  const {db,out}=fixture(t);
  const baseline=importLegacy(db,source);
  propose(db,out,out);
  const preview=migrateTreeReview(db);
  assert.equal(preview.state,'preview');
  assert.equal(preview.changes.length,10);
  assert.equal(get(db,"SELECT parent_id FROM category_nodes WHERE id='C1825'").parent_id,'C042');
  assert.equal(get(db,"SELECT count(*) n FROM reviews").n,0);
  const applied=migrateTreeReview(db,{apply:true});
  assert.equal(applied.state,'applied');
  assert.equal(get(db,"SELECT parent_id FROM category_nodes WHERE id='C1825'").parent_id,'C041');
  assert.equal(get(db,"SELECT name FROM category_nodes WHERE id='C450'").name,'碗');
  assert.equal(get(db,"SELECT approved_target FROM category_mappings WHERE legacy_id='C187'").approved_target,'C450');
  assert.equal(get(db,"SELECT parent_id FROM category_nodes WHERE id='C187'").parent_id,'C037');
  assert.equal(get(db,"SELECT count(*) n FROM q_mappings WHERE origin='delivery'").n,0);
  assert.equal(get(db,"SELECT count(*) n FROM q_mappings WHERE origin='tree_review_candidate' AND verification='unchecked'").n,applied.pending_q_candidates);
  assert.equal(get(db,'SELECT count(*) n FROM taxonomy_revision_overlaps').n,18);
  auditTree(db,out);
  assert.match(readFileSync(join(out,'q_search_queue.csv'),'utf8'),/"C450".*"Q153988","通用碗候选，交付待审"/);
  assert.deepEqual(verifyPreservation(db),baseline);
  assert.equal(migrateTreeReview(db,{apply:true}).state,'already_applied');
  assert.equal(get(db,'SELECT count(*) n FROM reviews').n,10);
});
test('确认的目录整理可重放，搅拌机款式共用 Q，登高凳等待交付 Q 审查',t => {
  const {db,out} = fixture(t);
  const baseline = importLegacy(db,source);
  propose(db,out,out);
  const decisions=JSON.parse(readFileSync(new URL('../data/reviews/approved_structure_20261122.json',import.meta.url),'utf8'));
  const applied=review(db,'fixture-reviewer',decisions);
  assert.deepEqual(review(db,'fixture-reviewer',decisions),applied);
  assert.deepEqual(verifyPreservation(db),baseline);
  assert.equal(get(db,"SELECT kind FROM category_nodes WHERE id='C021'").kind,'group');
  assert.equal(get(db,"SELECT count(*) n FROM category_nodes WHERE parent_id='C093' AND kind='legacy_subtype'").n,16);
  assert.equal(get(db,"SELECT name FROM category_nodes WHERE id='C492'").name,'搅拌机');
  assert.equal(get(db,"SELECT kind FROM category_nodes WHERE id='C493'").kind,'legacy_subtype');
  const blenders=rows(db,"SELECT * FROM assets WHERE primary_category_id='C492'");
  assert.equal(blenders.length,10);
  assert.ok(blenders.every(a=>a.status==='pending' && deliveryQ(db,a).qcode==='Q501862'));
  assert.equal(deliveryQ(db,{id:'fixture_chair',primary_category_id:'C093',subtype:'折叠椅'}).qcode,'Q15026');
  assert.equal(deliveryQ(db,{id:'fixture_blender',primary_category_id:'C492',subtype:'手持搅拌机'}).qcode,'Q501862');
  assert.equal(deliveryQ(db,get(db,"SELECT * FROM assets WHERE id='real_p_two_step_handhole_stool'")),null);
  assert.equal(auditQ(db,out).approved_delivery_mappings,2);
  propose(db,out,out);
  assert.match(readFileSync(join(out,'category_migration.csv'),'utf8'),/"C072","蜡笔".*?"keep","C072"/);
  assert.match(readFileSync(join(out,'qcode_review.csv'),'utf8'),/"C492","blender_portable".*?"Q501862","verified","C492"/);
  assert.equal(get(db,"SELECT proposed_target FROM category_mappings WHERE legacy_id='C493'").proposed_target,'C492');
  assert.equal(findings(db).counts.accepted,0);
  assert.equal(findings(db).counts.published,0);
});
test('P3 Q 查询离线默认待审，在线缓存及重试用隔离响应验证',async t => {
  const {out} = fixture(t);
  const fail = () => assert.fail('离线或缓存命中不发请求');
  assert.equal((await lookup(['Q104555'],out,{fetcher:fail}))[0].status,'pending');
  let calls=0;
  const fetcher=async () => {
    if (++calls===1) return {ok:false,status:429};
    return {ok:true,json:async()=>({entities:{Q104555:{id:'Q104555',labels:{zh:{value:'测试'}},claims:{
      P279:[{mainsnak:{datavalue:{value:{id:'Q1'}}}}]
    }}}})};
  };
  const [online] = await lookup(['Q104555'],out,{online:true,fetcher,pause:async()=>{}});
  assert.equal(calls,2);
  assert.equal(online.status,'pending_review');
  assert.deepEqual(online.subclass_of,['Q1']);
  assert.deepEqual((await lookup(['Q104555'],out,{fetcher:fail}))[0],online);
});
test('P4 柔性、专业、活体、套件和部件门槛，柔性例外只允许食品与室内盆栽',t => {
  const {db} = fixture(t);
  category(db,'T001','杯');
  for (const change of [{material:'flexible'},{usage:'industrial'},{living:'other'},{boundary:'part'},
    {interaction:'deformation'}]) assert.equal(scopeFor({...traits,...change}),'out_of_scope');
  assert.equal(scopeFor({...traits,boundary:'kit'}),'pending');
  assert.equal(scopeFor({...traits,material:'rigid_minor_soft'}),'in_scope');
  assert.equal(scopeFor({...traits,material:'flexible',exception:'food'}),'in_scope');
  assert.equal(scopeFor({...traits,material:'flexible',living:'indoor_potted_plant',exception:'indoor_potted_plant'}),'in_scope');
  assert.throws(()=>stage(db,'batch',[candidate('cap','T001',{traits:{...traits,boundary:'part'}})]),/范围/);
  assert.throws(()=>stage(db,'batch',[candidate('color','T001',{features:{color:'red'}})]),/差异/);
  const a=candidate('cup','T001',{components:[{name:'杯盖',detachable:true,independent_rigid_body:true}]});
  stage(db,'batch',[a]);
  assert.equal(get(db,'SELECT count(*) n FROM assets').n,1);
  assert.equal(get(db,'SELECT independent_rigid_body n FROM components').n,1);
  assert.throws(()=>stage(db,'other',[a]),/已存在/);
  assert.equal(stage(db,'batch',[a]),1);
});
test('P4 正文缺失、无效类别/主记录和循环无法绕过真实计数',t => {
  const {db} = fixture(t);
  category(db,'T001','杯');
  category(db,'T002','椅');
  const a=candidate('cup');
  stage(db,'a',[a]);
  approveAsset(db,a);
  approveQ(db);
  assert.equal(findings(db).counts.has_spec,0);
  assert.throws(()=>approve(db,'spec',a.id,{version:1,sha256:'fake'}),/当前版本/);
  assert.ok(parseSpec(Buffer.from('---\nasset_name: cup\n---\n')).errors.length);
  assert.throws(()=>run(db,"UPDATE assets SET primary_category_id='ghost'"),/FOREIGN KEY/);
  assert.throws(()=>run(db,"UPDATE assets SET status='duplicate',canonical_id='ghost'"),/FOREIGN KEY/);
  db.exec('PRAGMA foreign_keys=OFF');
  run(db,"UPDATE assets SET primary_category_id='ghost',status='duplicate',canonical_id='ghost'");
  assert.ok(graphErrors(db).some(e=>e.includes('ghost')));
  assert.equal(findings(db).counts.accepted,0);
  run(db,"UPDATE category_nodes SET parent_id='T002' WHERE id='T001'");
  run(db,"UPDATE category_nodes SET parent_id='T001' WHERE id='T002'");
  assert.ok(graphErrors(db).some(e=>e.includes('循环')));
});
test('P4 跨类跨批次去重，拒绝主记录后旧别名无法累计验收',t => {
  const {db} = fixture(t);
  category(db,'T001','椅');
  category(db,'T002','折叠椅');
  approveQ(db);
  approveQ(db,'T002');
  const a=candidate('chair');
  const b=candidate('folding_chair','T002',{identity:a.identity});
  stage(db,'march',[a]); approveAsset(db,a); accept(db,a);
  assert.equal(findings(db).counts.accepted,1);
  stage(db,'april',[b]); approveAsset(db,b);
  assert.equal(findings(db).counts.accepted,0);
  const [pair] = findings(db).pairs;
  assert.equal(pair.hard,true);
  assert.throws(()=>approve(db,'distinct',pair.left_id+'/'+pair.right_id,{pair_sha256:pair.pair_sha256}),/实物身份相同/);
  approveAsset(db,b,{canonical_id:a.id});
  assert.equal(findings(db).counts.accepted,1);
  review(db,'fixture-reviewer',[{subject:'asset',id:a.id,decision:'rejected',reason:'隔离拒绝'}]);
  assert.equal(findings(db).counts.accepted,0);
});
test('P5–P7 隔离最小试点、按哈希验收、版本失效、渲染和发布对账',t => {
  const {db,out} = fixture(t);
  category(db,'T001','笔');
  approveQ(db);
  const a=candidate('pen');
  stage(db,'pilot',[a]); approveAsset(db,a);
  assert.throws(()=>addSpec(db,a.id,md(a.id,undefined,'Q2')), /已核准/);
  const first = accept(db,a);
  assert.equal(approve(db,'spec',a.id,{version:1,sha256:hash(md(a.id))}),first);
  const stats = pilot(db,42,join(out,'pilot.md'),[{batch:'pilot',category_id:'T001',source_scope:'隔离夹具',
    search_minutes:0,raw:[{id:a.id,source:a.evidence[0].url},{id:'pen_color',source:'https://example.test/color',exclusion:'仅换色'}]}]);
  assert.equal(stats.sampled,1);
  assert.equal(get(db,'SELECT eligible_count n FROM pilot_samples').n,1);
  const target=join(out,'delivery');
  assert.equal(publish(db,target,true).manifest.length,1);
  assert.equal(get(db,'SELECT count(*) n FROM publications').n,0);
  assert.equal(publish(db,target,false).counts.published,1);
  assert.deepEqual(readFileSync(join(target,'specs','Q1','pen.md')),md(a.id));
  assert.equal(publish(db,target,false).counts.published,1);
  const site=join(out,'site');
  render(db,site);
  const html=readFileSync(join(site,'index.html'),'utf8');
  assert.ok(!html.includes('平底维持稳定'));
  new Script(html.match(/<script>\r?\n([\s\S]+?)<\/script>/)[1]);
  const snapshot=JSON.parse(html.match(/id="snapshot" type="application\/json">([\s\S]+?)<\/script>/)[1]);
  assert.equal(snapshot.counts.published,1);
  assert.equal(snapshot.pilot.length,1);
  assert.deepEqual(snapshot.coverage,{types:1,with_specs:1});
  const specPage=readFileSync(join(site,snapshot.assets[0].spec_path),'utf8');
  assert.match(specPage,/<h2>关键约束<\/h2>/);
  assert.match(specPage,/平底维持稳定/);
  assert.match(specPage,/查看原始 Markdown/);
  const updated=md(a.id,'新版本描述一件具有稳定形态的刚体物品，并记录了修改。');
  assert.equal(addSpec(db,a.id,updated),2);
  assert.equal(addSpec(db,a.id,updated),2);
  assert.deepEqual(findings(db).counts,{registered:1,has_spec:1,candidate_approved:1,accepted:0,published:0});
  assert.throws(()=>publish(db,join(out,'blocked'),false),/发布阻断/);
  assert.throws(()=>approve(db,'spec',a.id,{version:1,sha256:hash(md(a.id)),reason:'再次审批'}),/当前版本/);
  approve(db,'spec',a.id,{version:2,sha256:hash(updated)});
  assert.throws(()=>publish(db,target,false),/哈希|清单/);
  assert.equal(publish(db,join(out,'delivery_v2'),false).counts.published,1);
  review(db,'fixture-reviewer',[{subject:'qcode',id:'T001',category_id:'T001',decision:'rejected',reason:'撤销 Q'}]);
  assert.equal(findings(db).counts.accepted,0);
  assert.equal(rows(db,'SELECT * FROM publications').length,2);
});
