import {backup} from 'node:sqlite';
import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {check,extract,get,hash,inspect,open,rows,verifyPreservation,write} from './legacy.mjs';
import {duplicates,findings,graphErrors,normalize,parseSpec} from './policy.mjs';
import {csv} from './proposals.mjs';

export const encode = value => JSON.stringify(value,(_key,entry)=>
  entry instanceof Uint8Array ? {base64:Buffer.from(entry).toString('base64')} : entry);
const tableName = value => '"'+value.replaceAll('"','""')+'"';
export function inspectSchema(db) {
  const objects=rows(db,"SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name");
  const tables=objects.filter(x=>x.type==='table').map(({name})=>({
    name,count:get(db,'SELECT count(*) AS n FROM '+tableName(name)).n,
    columns:rows(db,'PRAGMA table_info('+tableName(name)+')'),
    foreign_keys:rows(db,'PRAGMA foreign_key_list('+tableName(name)+')'),
    indexes:rows(db,'PRAGMA index_list('+tableName(name)+')')
  }));
  return {...get(db,'PRAGMA schema_version'),...get(db,'PRAGMA user_version'),
    sqlite_version:get(db,'SELECT sqlite_version() AS v').v,tables,objects};
}
function logicalHash(db,schema) {
  return hash(encode(schema.tables.map(({name})=>[name,rows(db,'SELECT * FROM '+tableName(name)).map(encode).sort()])));
}
export function reconcile(db,htmlBytes) {
  const baseline=verifyPreservation(db);
  const snap=get(db,'SELECT * FROM source_snapshot');
  check(hash(htmlBytes)===snap.html_sha256 && Buffer.from(snap.payload).equals(extract(htmlBytes)), '原始 HTML 或嵌入 JSON 与基线不符');
  const {categories,items}=inspect(snap.payload);
  const cat=new Map(rows(db,'SELECT * FROM category_nodes').map(c=>[c.id,c]));
  const assets=new Map(rows(db,'SELECT * FROM assets').map(a=>[a.id,a]));
  const versions=rows(db,'SELECT * FROM spec_versions ORDER BY asset_id,version');
  const first=new Map(versions.filter(s=>s.version===1).map(s=>[s.asset_id,s]));
  const checklist=[];
  for (const c of categories) {
    const live=cat.get(c.id);
    const ok=live && live.legacy_kind===c.kind && live.legacy_qcode===(c.qcode??null) &&
      JSON.stringify(JSON.parse(live.legacy_match))===JSON.stringify(c.wikidata_match??null);
    checklist.push({subject:'category',id:c.id,original_parent:c.parent_id,current_parent:live?.parent_id,
      original_q:c.qcode,comparison:ok?'match':'mismatch'});
  }
  for (const a of items) {
    const live=assets.get(a.asset_id), spec=first.get(a.asset_id);
    checklist.push({subject:'asset',id:a.asset_id,original_parent:a.leaf_id,current_parent:live?.primary_category_id,
      original_q:a.spec_qcode,comparison:live?.legacy_leaf_id===a.leaf_id && live.legacy_qcode===(a.spec_qcode??null)?'match':'mismatch'});
    if (a.stage==='spec') {
      const {meta,errors}=parseSpec(spec.markdown);
      checklist.push({subject:'spec',id:a.asset_id+'@1',original_parent:a.leaf_id,current_parent:live?.primary_category_id,
        original_q:a.spec_qcode,sha256:spec.sha256,comparison:!errors.length && meta.asset_name===a.asset_id &&
          meta.asset_type===a.asset_type && meta.category===a.category && meta.qcode===a.spec_qcode?'match':'mismatch'});
    }
  }
  const integrity=get(db,'PRAGMA integrity_check').integrity_check;
  const errors=graphErrors(db);
  const qMisuse=rows(db,`SELECT q.id FROM q_mappings q LEFT JOIN reviews r ON r.id=q.review_id
    WHERE (q.origin<>'delivery' AND q.verification='verified') OR
      (q.origin='delivery' AND q.verification='verified' AND (r.id IS NULL OR r.subject<>'qcode' OR r.decision<>'approved'))`);
  const specErrors=versions.filter(s=>hash(s.markdown)!==s.sha256 || parseSpec(s.markdown).meta.qcode!==s.raw_qcode);
  const stageErrors=rows(db,`SELECT a.id FROM assets a WHERE a.stage='spec' AND NOT EXISTS
    (SELECT 1 FROM spec_versions s WHERE s.asset_id=a.id)`);
  const idCollisions=['category_nodes','assets'].flatMap(name=>rows(db,'SELECT id FROM '+name+' GROUP BY id HAVING count(*)>1'));
  check(integrity==='ok' && !errors.length && !qMisuse.length && !specErrors.length && !stageErrors.length &&
    !idCollisions.length && checklist.every(c=>c.comparison==='match'),'基线对账或完整性检查失败');
  return {baseline,integrity,errors,q_misuse:qMisuse.length,spec_errors:specErrors.length,stage_errors:stageErrors.length,
    id_collisions:idCollisions.length,checklist,
    parent_changes:checklist.filter(x=>x.subject==='category' && x.original_parent!==x.current_parent).length,
    reviews:rows(db,'SELECT subject,decision,count(*) n FROM reviews GROUP BY subject,decision'),
    q_states:rows(db,'SELECT origin,verification,count(*) n FROM q_mappings GROUP BY origin,verification'),
    counts:findings(db).counts};
}
export async function baselineSnapshot(dbPath,htmlPath,out) {
  mkdirSync(out,{recursive:true});
  const snapshot=resolve(out,'catalog.sqlite'), restored=resolve(out,'recovered.sqlite');
  check(![snapshot,restored].some(existsSync),'快照路径已有文件，请指定新的输出目录');
  const live=open(dbPath,{readOnly:true});
  let sourceLiveSchema;
  try { sourceLiveSchema=get(live,'PRAGMA schema_version').schema_version; await backup(live,snapshot); }
  finally { live.close(); }
  const frozen=open(snapshot,{readOnly:true});
  try {
    const schema=inspectSchema(frozen), result=reconcile(frozen,readFileSync(htmlPath));
    await backup(frozen,restored);
    const recovery=open(restored,{readOnly:true});
    try {
      const digest=logicalHash(frozen,schema);
      const restoredSchema=inspectSchema(recovery);
      const {schema_version:restoredVersion,...restoredDefinition}=restoredSchema;
      const {schema_version:sourceVersion,...sourceDefinition}=schema;
      check(encode(sourceDefinition)===encode(restoredDefinition) && digest===logicalHash(recovery,restoredSchema),
        '恢复副本逻辑数据或 schema 不一致');
      reconcile(recovery,readFileSync(htmlPath));
      const {checklist,...summary}=result;
      const manifest={created_at:new Date().toISOString(),source_db:resolve(dbPath),source_html:resolve(htmlPath),
        backup_method:'SQLite online backup',source_schema_version:sourceLiveSchema,snapshot_sha256:hash(readFileSync(snapshot)),
        recovered_sha256:hash(readFileSync(restored)),logical_sha256:digest,recovery:'passed',schema,summary};
      write(join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
      csv(join(out,'reconciliation.csv'),checklist,['subject','id','original_parent','current_parent','original_q','sha256','comparison']);
      write(join(out,'P0.md'),['# P0 SQLite 基线','',
        '快照 SHA-256 `'+manifest.snapshot_sha256+'`。SQLite 一致性备份恢复后，全部表逻辑哈希一致。','',
        '生产库 schema_version '+sourceLiveSchema+'，快照 '+sourceVersion+'，恢复副本 '+restoredVersion+'。共 '+schema.tables.length+' 张表。历史分类 '+summary.baseline.categories+
        '，款式 '+summary.baseline.assets+'，原稿 '+summary.baseline.specs+'，现行父级与历史不同 '+summary.parent_changes+' 个。','',
        '完整性、外键、分类循环、ID、规格正文及 Q 字段分离均通过。','',
        '现有生产审批沿用 reviews、q_mappings 和 publications。审核案例、标签和运行记录使用独立审核账本。','',
        ...schema.tables.map(t=>'- '+t.name+' '+t.count+' 行'),''].join('\n'));
      return {snapshot_sha256:manifest.snapshot_sha256,recovery:manifest.recovery,...summary};
    } finally { recovery.close(); }
  } finally { frozen.close(); }
}
export function contextBuilder(db,snapshotHash) {
  const cats=new Map(rows(db,'SELECT * FROM category_nodes').map(c=>[c.id,c]));
  const assets=rows(db,'SELECT * FROM assets ORDER BY id');
  const byAsset=new Map(assets.map(a=>[a.id,a]));
  const pairs=duplicates(db), at=new Date().toISOString();
  const brief=c=>({id:c.id,name:c.name,kind:c.kind,parent_id:c.parent_id,legacy_qcode:c.legacy_qcode});
  return (type,id)=>{
    check(['category','asset','spec'].includes(type)&&typeof id==='string','请提供 category、asset 或 spec 及 ID');
    const [assetId,version]=type==='spec'?id.split('@'):[id];
    const a=type==='category'?null:byAsset.get(assetId);
    const c=cats.get(type==='category'?id:a?.primary_category_id??a?.legacy_leaf_id);
    check(c && (type==='category' || a),'审核对象不存在 '+id);
    const path=[];
    for(let node=c;node;node=cats.get(node.parent_id)){check(!path.some(p=>p.id===node.id),'分类循环 '+node.id);path.unshift(brief(node));}
    const descendants=new Set([c.id]);
    let added;
    do {added=false;for(const node of cats.values()) if(descendants.has(node.parent_id)&&!descendants.has(node.id)){descendants.add(node.id);added=true;}}
    while(added);
    const related=assets.filter(x=>a?x.id===a.id:descendants.has(x.primary_category_id??x.legacy_leaf_id));
    const specs=related.flatMap(x=>rows(db,'SELECT * FROM spec_versions WHERE asset_id=? ORDER BY version',x.id)
      .map(({markdown,...s})=>({...s,markdown:type==='spec' && Number(version)===s.version?Buffer.from(markdown).toString('utf8'):undefined})));
    check(type!=='spec' || /^.+@[1-9][0-9]*$/.test(id)&&specs.some(s=>s.version===Number(version)),'规格版本不存在 '+id);
    const q=rows(db,'SELECT * FROM q_mappings WHERE category_id=? OR asset_id=? ORDER BY id',c.id,a?.id??'');
    const evidence=related.flatMap(x=>rows(db,'SELECT * FROM evidence WHERE asset_id=? ORDER BY id',x.id));
    const approvals=rows(db,'SELECT * FROM reviews WHERE subject_id=? OR subject_id=? OR subject_id=? ORDER BY id',
      c.id,a?.id??'',a?c.id+'/'+a.id:'');
    return {subject_type:type,subject_id:id,db_snapshot_hash:snapshotHash,retrieved_at:at,
      category:{...c,normalized_name:normalize(c.name),source:'db:category:'+c.id},asset:a,path,
      children:[...cats.values()].filter(x=>x.parent_id===c.id).map(brief),
      siblings:[...cats.values()].filter(x=>x.parent_id===c.parent_id&&x.id!==c.id).map(brief),
      aliases:JSON.parse(c.synonyms),q_mappings:q,approvals,
      related_assets:related.map(({original,...rest})=>rest),specs,evidence,
      overlaps:pairs.filter(p=>related.some(x=>x.id===p.left_id||x.id===p.right_id)),
      affected_category_ids:[...descendants].sort(),affected_asset_ids:related.map(x=>x.id)};
  };
}
