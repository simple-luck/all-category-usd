import assert from 'node:assert/strict';
import {spawnSync, execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archive, check, get, hash, open, rows, rule, run, transaction, write} from './src/legacy.mjs';
import {lines, locateFeedback, readBundle, sealBundle} from './src/production-bundle.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const catalog = 'asset_catalog/catalog.mjs';
const args = process.argv.slice(2);
const pretty = object => JSON.stringify(object,null,2)+'\n';
const read = path => readFileSync(join(root,path));
const decision = (subject,id,reason,extra={}) => ({subject,id,decision:'approved',reason,...extra});
const actor = 'synthetic-fixture';
const acceptedId = 'synthetic_c492_bench';
const aliasId = 'synthetic_c492_color_alias';
const evidenceUrl = 'https://fixture.invalid/c492/bench';
const productionVersion = 'c492-pilot.1';

function pilot(directory, runId, checkpoint) {
  check(/^[a-z0-9][a-z0-9_-]{1,63}$/.test(runId), '需要有效 run ID');
  const base = resolve(directory);
  const bundle = join(base,runId);
  if (existsSync(bundle)) {
    const {manifest} = readBundle(bundle);
    check(manifest.production_run_id === runId, '封存 run ID 不符');
    return {replayed:true, manifest};
  }
  mkdirSync(base,{recursive:true});
  const work = join(base,runId+'.work');
  mkdirSync(work,{recursive:true});
  const dbPath = join(work,'synthetic.sqlite');
  const validation = join(work,'validation');
  const reviewsPath = join(work,'reviews');
  const file = (name, content) => {
    const path = join(work,name);
    archive(path,content);
    return path;
  };
  const command = (name, options=[], failure) => {
    const result = spawnSync(process.execPath,[join(root,catalog),name,'--db',dbPath,...options],
      {encoding:'utf8', maxBuffer:4*1024*1024});
    if (result.error) throw result.error;
    if (failure) {
      assert.equal(result.status,1,result.stdout+result.stderr);
      assert.match(result.stderr,failure);
      return result.stderr.trim();
    }
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const submit = (name, list, failure) => command('review-import',
    ['--reviewer',actor,'--input',file(name+'.json',pretty(list))],failure);
  const query = callback => {
    const db = open(dbPath,{readOnly:true});
    try { return callback(db); } finally { db.close(); }
  };
  const traits = {boundary:'standalone',independentUse:true,usage:'daily',material:'rigid',interaction:'rigid',
    living:'none',exception:'none'};
  const entry = {id:acceptedId,title:'环形托座台式搅拌机',category:'C492',subtype:'台式',traits,
    identity:'synthetic-fixture-c492-physical-01',
    features:{structure:'环形托座与可提起的杯体',interaction:'杯体沿竖直方向脱离底座'},
    differentiator:'环形托座的水平肩面承重，杯体沿外圈导向壁抬起。',
    evidence:[{url:evidenceUrl,locator:'合成观察记录中的托座、杯体和装配说明'}],
    components:[{name:'杯盖',detachable:true,independent_rigid_body:true}]};
  const alias = {...entry,id:aliasId,title:'同一台搅拌机的深色涂装'};
  const outOfScope = {...entry,id:'synthetic_c492_lid',title:'替换杯盖',
    traits:{...traits,boundary:'part',independentUse:false}};
  const categories = [
    ['C109','厨房电器',null,'group','approved',null,null],
    ['C093','椅凳',null,'unclassified','needs_review',null,null],
    ['C492','台式搅拌机','C109','unclassified','needs_review',null,'Q501862'],
    ['C493','手持搅拌机','C492','legacy_subtype','approved',null,null]
  ];
  const history = 'asset_catalog/data/reviews/approved_structure_20261122.json';
  const approvals = JSON.parse(read(history)).filter(d => ['category','qcode'].includes(d.subject) &&
    ['C093','C492'].includes(d.id));
  const scores = [
    decision('score','C492','合成配额用试点评分',{value:4,frequency:'家庭厨房常见',
      interaction:'可拿取杯体、开盖及旋转',feasibility:'可拆装结构可用刚体表达',diversity:'台式与浸入式结构可从公开产品核对'}),
    decision('score','C093','合成配额用试点评分',{value:5,frequency:'家庭、学校和公共空间常见',
      interaction:'可搬放、折叠与承托',feasibility:'承重和铰接可用刚体表达',diversity:'当前公开证据覆盖折叠款'})
  ];
  const spec = Buffer.from(read('asset_catalog/tests/fixtures/c492/bench_blender.md').toString('utf8').replace(/\r\n/g,'\n'));
  const quotaInput = read('asset_catalog/data/reviews/c492_pilot_quota.json');
  const snapshot = pretty({origin:'synthetic',categories,approvals,scores,entries:[entry,alias,outOfScope],
    spec_sha256:hash(spec),quota_input_sha256:hash(quotaInput)});
  const evidence = pretty({origin:'synthetic',claims:entry.features,difference:entry.differentiator,
    observations:['同一具机身重涂仍有相同身份','杯底水平肩面承托，杯盖由杯口止挡',
      '底座硬塑料外壳、金属托座、透明硬塑料杯与中央金属刀盘',
      '夹具名义尺寸（mm）：底座 180 × 190，整机高 340，把手净空 30']});
  const schema = 'asset_catalog/data/migrations/001.sql';
  const checksums = paths => paths.map(path => ({path,sha256:hash(read(path))}));
  const policy = checksums(['asset_catalog/src/policy.mjs','asset_catalog/docs/DECISIONS.md',history]);
  const git = (...options) => execFileSync('git',options,{cwd:root,encoding:'utf8'}).trim();
  const metadata = {
    schema_version:1,db_schema_revision:[{id:'001',sha256:hash(read(schema))}],
    production_run_id:runId,production_version:productionVersion,git_commit:git('rev-parse','HEAD'),
    working_tree_dirty:Boolean(git('status','--porcelain')),
    source_snapshot_sha256:hash(snapshot),policy_version:rule,policy_hash:hash(pretty(policy)),
    production_gate_version:rule,origin:'synthetic',generation:{method:'hand-authored fixture; Node 24 production CLI'},
  };
  const identity = pretty({metadata,policy,implementation:checksums([catalog,'asset_catalog/src/review.mjs',
    'asset_catalog/src/delivery.mjs','asset_catalog/src/production-bundle.mjs','asset_catalog/src/production-quota.mjs',
    'asset_catalog/production-pilot.mjs'])});
  check(!existsSync(dbPath) || existsSync(join(work,'run-input.json')), '恢复目录缺少该合成库的输入回执');
  file('run-input.json',identity);
  const startedPath = join(work,'started.txt');
  if (!existsSync(startedPath)) file('started.txt',new Date().toISOString());
  metadata.created_at = readFileSync(startedPath,'utf8');
  if (!existsSync(dbPath)) command('init-db');
  const seed = open(dbPath);
  try {
    transaction(seed,() => {
      for (const row of categories) run(seed,`INSERT INTO category_nodes
        (id,name,parent_id,kind,status,legacy_qcode,legacy_match) VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,...row);
      run(seed,`INSERT INTO q_mappings(category_id,qcode,origin,relation)
        VALUES('C492','Q501862','reference','unknown') ON CONFLICT DO NOTHING`);
    });
  } finally { seed.close(); }
  submit('category-q-score',[...approvals,...scores]);
  const stage = (a, batch, failure) => command('stage-candidates',
    ['--batch',batch,'--input',file(a.id+'.json',pretty([a]))],failure);
  const excluded = stage(outOfScope,'synthetic-c492-a',/范围外或待审/);
  stage(entry,'synthetic-c492-a');
  stage(alias,'synthetic-c492-b');
  const pairFile = join(work,'hard-pair.json');
  if (!existsSync(pairFile)) {
    command('validate',['--out',validation,'--reviews',reviewsPath]);
    const pair = readFileSync(join(reviewsPath,'duplicate_review.csv'),'utf8');
    const row = pair.split(/\r?\n/).find(line => line.startsWith('"'+acceptedId+'","'+aliasId+'"'));
    assert.match(row ?? '', /相同实物身份/);
    file('hard-pair.json',pretty({left_id:acceptedId,right_id:aliasId,sha256:row.match(/[0-9a-f]{64}/)[0]}));
  }
  if (checkpoint) return {checkpoint:'candidates',registered:query(db => get(db,'SELECT count(*) AS n FROM assets').n)};
  const pair = JSON.parse(readFileSync(pairFile,'utf8'));
  const add = failure => command('add-spec',['--id',acceptedId,'--input',file('bench_blender.md',spec)],failure);
  const failuresFile = join(work,'failures.json');
  if (!existsSync(failuresFile)) {
    const noApproval = add(/仅批准候选/);
    const hardDuplicate = submit('reject-distinct',[decision('distinct',acceptedId+'/'+aliasId,
      '夹具故意把同一实物标为两款',{pair_sha256:pair.sha256})],/实物身份相同/);
    file('failures.json',pretty({excluded,noApproval,hardDuplicate}));
  }
  submit('approve-fixture',[decision('asset',acceptedId,'合成观察记录支持范围与结构',{verified_urls:[evidenceUrl]}),
    decision('asset',aliasId,'合成复核确认同一实物，合并涂装别名',{verified_urls:[evidenceUrl],canonical_id:acceptedId})]);
  const {version} = add();
  const specApproval = decision('spec',acceptedId,'合成版的刚体交互、去品牌和来源声明通过',
    {version,sha256:hash(spec),checks:{asset_boundary:true,brand_free:true,physics:true,source_claims:true}});
  const staleHash = submit('reject-stale-spec',[{...specApproval,sha256:'0'.repeat(64)}],/当前版本和哈希/);
  submit('approve-spec',[specApproval]);
  const counts = command('validate',['--out',validation,'--reviews',reviewsPath,'--strict',
    '--quota',file('quota-input.json',quotaInput)]);
  const preview = command('publish',['--dry-run']);
  assert.deepEqual(counts,{registered:2,has_spec:1,candidate_approved:1,accepted:1,published:0});
  assert.equal(preview.manifest.length,1);
  const [receipt] = preview.manifest;
  assert.equal(receipt.sha256,hash(spec));
  const payload = query(db => {
    const allReviews = rows(db,'SELECT * FROM reviews ORDER BY id');
    const ref = id => 'review:'+id;
    const reviewRefs = id => allReviews.filter(r => r.subject_id === id).map(r => ref(r.id));
    const q = rows(db,'SELECT * FROM q_mappings ORDER BY id');
    const evidenceRows = rows(db,'SELECT * FROM evidence ORDER BY id');
    const common = {origin:'synthetic',spec_version:null,spec_sha256:null,human_confirmation:null};
    const records = ['C093','C492'].map(id => ({...common,record_id:'category:'+id,category_id:id,asset_id:null,
      status:'approved',evidence_refs:[],review_refs:reviewRefs(id),q_mappings:q.filter(row => row.category_id === id)}));
    for (const a of rows(db,'SELECT * FROM assets ORDER BY id')) records.push({...common,record_id:'asset:'+a.id,
      asset_id:a.id,category_id:a.primary_category_id,status:a.status,scope:a.scope,canonical_id:a.canonical_id,
      identity:a.identity,features:JSON.parse(a.features),differentiator:a.differentiator,
      evidence_refs:evidenceRows.filter(e => e.asset_id === a.id).map(e => 'evidence:'+e.id),review_refs:reviewRefs(a.id)});
    records.push({...common,record_id:'spec:'+acceptedId+'@'+version,asset_id:acceptedId,
      category_id:receipt.category_id,status:'accepted',spec_version:version,spec_sha256:receipt.sha256,
      raw_qcode:'Q501862',approved_qcode:receipt.qcode,markdown_path:receipt.relative_path,
      evidence_refs:receipt.source_ids.map(id => 'evidence:'+id),review_refs:[ref(receipt.review_id)]});
    return {
      'records.jsonl':lines(records),
      'reviews.jsonl':lines(allReviews.map(r => ({...r,id:ref(r.id),origin:'synthetic',details:JSON.parse(r.details)}))),
      'evidence.jsonl':lines(evidenceRows.map(e => ({id:'evidence:'+e.id,asset_id:e.asset_id,source_type:'synthetic',
        locator:e.locator,retrieved_at:metadata.created_at,content_sha256:hash(evidence),source_uri:e.url,
        controlled_ref:'evidence/fixture.json',verified:Boolean(e.verified),supports:['structure','interaction','identity']}))),
      'evidence/fixture.json':evidence,'source/synthetic-snapshot.json':snapshot,'provenance.json':identity,
      [receipt.relative_path]:spec,'publish-preview.json':pretty(preview),'dedup-pair.json':pretty(pair),
      'failures.json':pretty({...JSON.parse(readFileSync(failuresFile,'utf8')),staleHash}),
      'quality.md':readFileSync(join(validation,'quality.md')),
      'quota.md':readFileSync(join(validation,'quota.md')),
      'quota.json':readFileSync(join(validation,'quota.json'))
    };
  });
  return {counts,manifest:sealBundle(bundle,metadata,payload)};
}

try {
  const [mode, directory, argument, option] = args;
  let result;
  if (mode === 'verify' && args.length === 2) result = readBundle(directory).manifest;
  else if (mode === 'locate' && (args.length === 3 || args.length === 4)) {
    const input = readFileSync(argument,'utf8').trim();
    const matches = option ? input.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
      .filter(row => row.feedback_id === option) : [JSON.parse(input)];
    check(matches.length === 1,'反馈 ID 缺失或重复 '+option);
    result = locateFeedback(directory,matches[0]);
  }
  else if (mode === 'run' && directory && argument && (!option || option === '--stop-after-stage') && args.length <= 4)
    result = pilot(directory,argument,Boolean(option));
  else throw new Error('production-pilot.mjs run <dir> <run-id> [--stop-after-stage] | verify <bundle> | locate <bundle> <feedback.jsonl> [feedback-id]');
  console.log(pretty(result));
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
