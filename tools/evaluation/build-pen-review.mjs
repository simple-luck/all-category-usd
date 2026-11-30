import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {extractSpecFeatures} from '../shared/spec-review-features.mjs';

const local = path => new URL(path, import.meta.url);
const input = process.argv[2] ?? fileURLToPath(local('../data/catalog.sqlite'));
const output = process.argv[3] ?? fileURLToPath(local('../data/reports/agent-review/p1/pen-study/'));
const study = JSON.parse(readFileSync(local('../data/reviews/pen-identity-study.json'),'utf8'));
const db = new DatabaseSync(input,{readOnly:true});
db.exec('BEGIN');
try {
  const counts = Object.fromEntries(['category_nodes','assets','spec_versions'].map(table =>
    [table,db.prepare('SELECT count(*) AS n FROM '+table).get().n]));
  const refs = db.prepare('SELECT url,model,locator,verified FROM evidence WHERE asset_id=? ORDER BY id');
  const specs = db.prepare(`SELECT s.*,a.title,COALESCE(a.primary_category_id,a.legacy_leaf_id) AS category_id,
    a.primary_category_id,a.stage,a.batch FROM spec_versions s
    JOIN assets a ON a.id=s.asset_id ORDER BY s.asset_id,s.version`).all().map(row => {
    const {asset_id,version,sha256,markdown,source_path,title,category_id,primary_category_id,stage,batch}=row;
    if(createHash('sha256').update(markdown).digest('hex')!==sha256)
      throw new Error('Spec hash mismatch: '+asset_id+'/'+version);
    return {asset_id,version,spec_sha256:sha256,source_path,title,category_id,primary_category_id,stage,batch,
      ...extractSpecFeatures(Buffer.from(markdown).toString('utf8'),refs.all(asset_id))};
  });
  const penNodes=db.prepare(`WITH RECURSIVE pen(id) AS (
    SELECT 'C021' UNION SELECT c.id FROM category_nodes c JOIN pen ON c.parent_id=pen.id
  ) SELECT c.id,c.name,c.parent_id,c.kind,c.legacy_qcode,
    (SELECT count(*) FROM assets a WHERE COALESCE(a.primary_category_id,a.legacy_leaf_id)=c.id) AS assets,
    (SELECT count(*) FROM spec_versions s JOIN assets a ON a.id=s.asset_id WHERE COALESCE(a.primary_category_id,a.legacy_leaf_id)=c.id) AS spec_versions
    FROM category_nodes c JOIN pen ON pen.id=c.id ORDER BY c.id`).all();
  const signPenNodes=db.prepare("SELECT id,name,parent_id FROM category_nodes WHERE name LIKE '%签字笔%'").all();
  const noSpec = db.prepare(`SELECT a.id,a.title,a.stage FROM assets a
    WHERE NOT EXISTS (SELECT 1 FROM spec_versions s WHERE s.asset_id=a.id) ORDER BY a.id`).all();
  const missing = Object.fromEntries(['geometry','mechanism','moving_parts','interactions','visual_design','sources']
    .map(key=>[key,specs.filter(s=>s[key].state==='needs_evidence').length]));
  mkdirSync(output,{recursive:true});
  writeFileSync(output+'/spec-features.jsonl',specs.map(s=>JSON.stringify(s)).join('\n')+'\n','utf8');
  writeFileSync(output+'/pen-trial.json',JSON.stringify({...study,counts,missing,noSpec,penNodes,signPenNodes},null,2)+'\n','utf8');
  console.log(JSON.stringify({version:study.version,counts,missing,assets_without_spec:noSpec.length,
    pen_nodes:penNodes.length,external_pairs:study.comparisons.length,output}));
} finally {
  db.exec('ROLLBACK');
  db.close();
}
