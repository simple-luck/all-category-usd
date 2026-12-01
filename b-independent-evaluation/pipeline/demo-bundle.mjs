// Two authored development packages for exercising the A/B interface offline.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hash} from '../../tools/shared/legacy.mjs';
import {lines, sealBundle} from '../../tools/shared/production-bundle.mjs';

const bench = 'synthetic_c492_bench';
const fixtureTime = '2026-11-30T00:00:00Z';
const json = value => JSON.stringify(value, null, 2) + '\n';

// Give the authored fixture a reproducible Git revision even in a source ZIP.
// Only the temporary fixture repository is versioned by these commands.
function fixtureRevision(snapshot, specFiles) {
  const cwd = mkdtempSync(join(tmpdir(), 'usd-b-fixture-'));
  const env = {...process.env, GIT_AUTHOR_NAME:'Fixture', GIT_COMMITTER_NAME:'Fixture',
    GIT_AUTHOR_EMAIL:'fixture@example.invalid', GIT_COMMITTER_EMAIL:'fixture@example.invalid',
    GIT_AUTHOR_DATE:fixtureTime, GIT_COMMITTER_DATE:fixtureTime};
  for (const name of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[name];
  const git = (...args) => execFileSync('git', ['-c','core.autocrlf=false','-c','commit.gpgsign=false', ...args],
    {cwd, env, encoding:'utf8', stdio:['ignore','pipe','pipe']}).trim();
  try {
    git('init','-q','--object-format=sha1');
    writeFileSync(join(cwd,'source.json'), snapshot);
    for (const [name,markdown] of Object.entries(specFiles)) writeFileSync(join(cwd,name),markdown);
    git('add','--','source.json',...Object.keys(specFiles));
    return git('commit-tree',git('write-tree'),'-m','Synthetic B development fixture');
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

function reconciliationFixture(version) {
  const corrected = version === 2;
  const q = corrected ? 'Q501862' : 'Q123';
  const template = readFileSync(new URL('../../tests/fixtures/c492/bench_blender.md',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const markdown = template.replace('qcode: Q501862','qcode: '+q);
  const source = json({origin:'synthetic', title:'台式搅拌机观察记录', model:'B-DEMO-01',
    observations:['杯底落在底座的环形托座上，可以向上提起。','同一实物另有深色涂装。']});
  const evidencePath = 'evidence/bench.json';
  const specPath = 'specs/'+q+'/'+bench+'.md';
  const common = {category_id:'C492',asset_id:null,status:'approved',spec_version:null,spec_sha256:null,
    origin:'synthetic',human_confirmation:null,evidence_refs:[],review_refs:[]};
  const category = {...common,record_id:'category:C492', name:'台式搅拌机',
    q_mappings:[{qcode:'Q501862', origin:'delivery', verification:'verified',relation:'exact'}]};
  const asset = (id, description, identity, evidence_refs) => ({...common,record_id:'asset:'+id,
    asset_id:id, title:description,identity,features:{structure:description},scope:'in_scope',evidence_refs});
  const records = [category,
    asset(bench,'可提起杯体的环形托座搅拌机','demo-bench-01',['ev-01']),
    {...asset('synthetic_c492_02','深色环形托座搅拌机','demo-bench-01',['ev-02']),
      canonical_id:corrected ? bench : null},
    {...asset('synthetic_c492_03','结构待查的台式器具','demo-bench-03',[]),status:'needs_review',scope:'pending'},
    {...common,record_id:'spec:'+bench+'@'+version,asset_id:bench,status:'draft',
      spec_version:version,spec_sha256:hash(markdown),approved_qcode:q,raw_qcode:q,markdown_path:specPath,
      evidence_refs:['ev-01']}];
  const evidence = ['ev-01','ev-02'].map((id,i) => ({id,asset_id:records[i+1].asset_id,
    source_type:'synthetic',source_uri:'https://fixture.invalid/bench',retrieved_at:fixtureTime,
    locator:'合成观察单，第 1 段',content_sha256:hash(source),controlled_ref:evidencePath}));
  return {records,evidence,reviews:[],attachments:{[evidencePath]:source,[specPath]:markdown},
    specFiles:{'spec.md':markdown}};
}

function tagFixture(version) {
  const qcode = 'Q501862';
  const common = {category_id:'C492',asset_id:null,status:'approved',spec_version:null,spec_sha256:null,
    origin:'synthetic',human_confirmation:null,evidence_refs:[],review_refs:[]};
  const records = [{...common,record_id:'category:C492',name:'台式搅拌机',
    q_mappings:[{qcode,origin:'delivery',verification:'verified',relation:'exact'}]}];
  const evidence = [], reviews = [], attachments = {}, specFiles = {};
  for (const [id,color,token] of [['tag_bench_01','红','RED'],['tag_bench_03','蓝','BLUE']]) {
    const sourceId = 'ev-'+id;
    const sourcePath = 'evidence/'+id+'.json';
    const specPath = 'specs/'+qcode+'/'+id+'.md';
    const title = color+'色铰接杯盖台式搅拌机';
    const detail = '杯盖以杯口后方的横向销轴连接杯体，翻开至直立位置时由止挡限位。';
    const tag = [qcode,token,'OPENABLE','HINGED_LID'].join('-');
    const source = json({origin:'synthetic',title,observations:[
      color+'色样机：杯底直径 90 mm，把手净空 30 mm。',detail]});
    const markdown = [
      '---','asset_name: '+id,'asset_type: prop','category: kitchen_appliance','qcode: '+qcode,
      'tag: '+tag,'---','','# '+title,'',
      '合成演练物品。'+color+'色杯体落在刚性底座上，杯底直径 90 mm，把手净空 30 mm。','',
      '## 交互','','- 托住把手提起杯体。'+detail,'','## 关键约束','',
      '- 翻盖绕单一销轴旋转，闭合时落在杯口边缘，达到止挡时停止转动。',''
    ].join('\n');
    const asset = {...common,record_id:'asset:'+id,asset_id:id,title,identity:'source-entry-'+id,
      scope:'in_scope',features:{structure:'铰接杯盖',interaction:'翻盖'},evidence_refs:[sourceId]};
    if (version===2 && token==='BLUE') {
      asset.canonical_id='tag_bench_01';
      asset.review_refs=['review:color-pair'];
      reviews.push({id:asset.review_refs[0],subject:'asset',subject_id:id,reviewer:'synthetic-fixture',
        decision:'approved',reason:'合成复核确认两次登记对应同款重涂，销轴、止挡和杯体尺寸一致。',
        reviewed_at:fixtureTime,rule_version:'B-1',origin:'synthetic',details:{canonical_id:asset.canonical_id}});
    }
    records.push(asset,{...common,record_id:'spec:'+id+'@1',asset_id:id,status:'draft',spec_version:1,
      spec_sha256:hash(markdown),approved_qcode:qcode,raw_qcode:qcode,markdown_path:specPath,evidence_refs:[sourceId]});
    evidence.push({id:sourceId,asset_id:id,source_type:'synthetic',source_uri:'https://fixture.invalid/'+id,
      retrieved_at:fixtureTime,locator:'合成观察单，杯体与销轴',content_sha256:hash(source),controlled_ref:sourcePath});
    attachments[sourcePath]=source;
    attachments[specPath]=markdown;
    specFiles[id+'.md']=markdown;
  }
  // Sorting by ID places a third record between the two tagged documents. The pair
  // cannot be found by the previous same-category adjacent-record comparison alone.
  records.push({...common,record_id:'asset:tag_bench_02',asset_id:'tag_bench_02',
    title:'旋拧式杯盖样机',identity:'source-entry-tag_bench_02',status:'needs_review'});
  return {records,evidence,reviews,attachments,specFiles};
}

export function createDemoBundle(directory, version, {tagged=false}={}) {
  if (![1,2].includes(version)) throw new Error('合成样例仅有 v1 和 v2');
  const {records,evidence,reviews,attachments,specFiles} = tagged ? tagFixture(version) : reconciliationFixture(version);
  const snapshot = json({origin:'synthetic',records,evidence});
  const policy = readFileSync(new URL('../../tools/shared/policy.mjs',import.meta.url));
  const policyFiles = [{path:'tools/shared/policy.mjs',sha256:hash(policy)}];
  const migration = readFileSync(new URL('../../data/migrations/001.sql',import.meta.url));
  const runId = (tagged ? 'b-demo-tag-c492-v' : 'b-demo-c492-v')+version;
  const metadata = {schema_version:1,production_run_id:runId,production_version:'b-authored-demo.'+version,
    db_schema_revision:[{id:'001',sha256:hash(migration)}],git_commit:fixtureRevision(snapshot,specFiles),
    working_tree_dirty:false,created_at:fixtureTime,source_snapshot_sha256:hash(snapshot),
    policy_version:'B-1',policy_hash:hash(json(policyFiles)),production_gate_version:'B-1',origin:'synthetic',
    generation:{method:'B team hand-authored synthetic fixture',git_scope:'source.json and '+Object.keys(specFiles).join(' and ')}};
  mkdirSync(directory,{recursive:true,mode:0o700});
  const path = join(directory,runId);
  sealBundle(path, metadata, {'records.jsonl':lines(records),'evidence.jsonl':lines(evidence),
    'reviews.jsonl':reviews.length ? lines(reviews) : '','provenance.json':json({metadata,policy:policyFiles}),
    'source/synthetic-snapshot.json':snapshot,...attachments});
  return path;
}
