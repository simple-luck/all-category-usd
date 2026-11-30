import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {randomUUID} from 'node:crypto';

export const hash = value => createHash('sha256').update(value).digest('hex');
export const json = value => JSON.stringify(value);
export const rule = 'B-1';
export const validQ = value => typeof value === 'string' && /^Q[1-9][0-9]*$/.test(value);
export function check(ok, message) { if (!ok) throw new Error(message); }
export function write(path, value) {
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, value);
}
export function archive(path, value) {
  mkdirSync(dirname(path), {recursive: true});
  const temp = path + '.' + randomUUID();
  writeFileSync(temp, value, {flag:'wx'});
  try {
    linkSync(temp, path);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    check(readFileSync(path).equals(Buffer.from(value)), '归档内容冲突 ' + path);
  } finally { unlinkSync(temp); }
}
export function open(path, {readOnly=false}={}) {
  const db = new DatabaseSync(path,{readOnly});
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  return db;
}
export function init(db) {
  const {user_version} = db.prepare('PRAGMA user_version').get();
  check(user_version <= 1, '数据库版本高于当前程序');
  if (!user_version) transaction(db, () => db.exec(readFileSync(
    new URL('../../data/migrations/001.sql', import.meta.url), 'utf8')));
}
export const rows = (db, sql, ...args) => db.prepare(sql).all(...args);
export const get = (db, sql, ...args) => db.prepare(sql).get(...args);
export const run = (db, sql, ...args) => db.prepare(sql).run(...args);
export function transaction(db, body) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = body();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export function extract(html) {
  const utf8 = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(html);
  // Tokenize comments, quoted attributes and raw text elements before inspecting script IDs.
  const tokens = /<!--[\s\S]*?-->|<(\/?[a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/gi;
  const matches = [];
  for (let token; (token = tokens.exec(utf8));) {
    const tag = token[1]?.toLowerCase();
    if (!['script','style','textarea','title','xmp','iframe','noembed','noframes'].includes(tag)) continue;
    const end = new RegExp('</' + tag + '\\s*>', 'gi');
    end.lastIndex = tokens.lastIndex;
    const close = end.exec(utf8);
    check(close, 'HTML 原始文本元素未闭合 ' + tag);
    const attrs = {};
    for (const attr of token[2].matchAll(/([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      const [, key, double, single, bare] = attr;
      attrs[key.toLowerCase()] ??= double ?? single ?? bare ?? '';
    }
    if (tag === 'script' && attrs.id === 'catalog-data') {
      check(attrs.type?.toLowerCase() === 'application/json', 'catalog-data 类型错误');
      matches.push(Buffer.from(utf8.slice(tokens.lastIndex, close.index)));
    }
    tokens.lastIndex = end.lastIndex;
  }
  check(matches.length === 1, '需要唯一的 script#catalog-data');
  return matches[0];
}
export function inspect(payload) {
  const data = JSON.parse(Buffer.from(payload).toString('utf8'));
  const categories = data.category_nodes;
  const items = data.items;
  check(data.schema_version === 1 && Array.isArray(categories) && Array.isArray(items), '未知基线格式');
  const groups = categories.filter(c => c.kind === 'group').length;
  const leaves = categories.filter(c => c.kind === 'leaf').length;
  const specs = items.filter(a => a.stage === 'spec' && typeof a.markdown === 'string' && a.markdown.trim()).length;
  const prototypes = items.filter(a => a.stage === 'prototype' && !Object.hasOwn(a,'markdown')).length;
  check(categories.length === 1909 && groups === 214 && leaves === 1695 &&
    items.length === 135 && specs === 119 && prototypes === 16, '基线数量或 stage/正文不一致');
  return {data, categories, items, counts:{categories:categories.length, groups, leaves, assets:items.length, specs, prototypes}};
}
export function importLegacy(db, html, out) {
  const payload = extract(html);
  const {data, categories, items, counts} = inspect(payload);
  const htmlHash = hash(html), jsonHash = hash(payload);
  if (out) {
    archive(join(out,'source.html'), html);
    archive(join(out,'source.sha256'), htmlHash + '  source.html\n');
    archive(join(out,'legacy_catalog.json'), payload);
    archive(join(out,'snapshot.json'), JSON.stringify({htmlHash,jsonHash,...counts},null,2)+'\n');
    for (const item of items.filter(a => a.stage === 'spec')) {
      check(/^[a-z0-9_]+$/.test(item.asset_id), '无效归档 ID');
      archive(join(out,'specs',item.asset_id+'.md'), Buffer.from(item.markdown));
    }
  }
  transaction(db, () => {
    const previous = get(db,'SELECT * FROM source_snapshot');
    if (previous) {
      check(previous.html_sha256 === htmlHash && previous.json_sha256 === jsonHash, '禁止覆盖基线');
      verifyPreservation(db);
      return;
    }
    run(db,'INSERT INTO source_snapshot VALUES(1,?,?,?,?)',htmlHash,jsonHash,data.schema_version,payload);
    for (const [ordinal,c] of categories.entries()) {
      run(db,`INSERT INTO category_nodes(id,name,parent_id,kind,status,legacy_kind,legacy_qcode,legacy_match,original,ordinal)
        VALUES(?,?,?,?,'needs_review',?,?,?,?,?)`, c.id,c.name,c.parent_id,c.kind === 'group' ? 'group' : 'unclassified',
      c.kind,c.qcode ?? null,json(c.wikidata_match ?? null),json(c),ordinal);
      for (const [origin,q,match] of [['legacy_node',c.qcode,null],['legacy_reference',c.wikidata_match?.id,c.wikidata_match]]) {
        if (q) run(db,`INSERT INTO q_mappings(category_id,qcode,origin,relation,evidence_url,evidence_label)
          VALUES(?,?,?,?,?,?)`,c.id,q,origin,match?.relation ?? 'unknown',match?.url ?? null,match?.label ?? null);
      }
    }
    for (const [ordinal,a] of items.entries()) {
      run(db,`INSERT INTO assets(id,title,legacy_leaf_id,legacy_qcode,original,ordinal,stage,batch,features)
        VALUES(?,?,?,?,?,?,?,'legacy',?)`,a.asset_id,a.title,a.leaf_id,a.spec_qcode ?? null,json(a),ordinal,a.stage,
      a.feature ? json([a.feature]) : null);
      if (a.markdown) {
        run(db,'INSERT INTO spec_versions VALUES(?,1,?,?,?,?,?)',a.asset_id,Buffer.from(a.markdown),
          hash(a.markdown),a.spec_qcode,a.source_archive,a.source_path);
        run(db,`INSERT INTO q_mappings(category_id,asset_id,qcode,origin,relation)
          VALUES(?,?,?,'legacy_spec','unknown')`,a.leaf_id,a.asset_id,a.spec_qcode);
      }
      const urls = new Set([a.source,...(a.markdown?.match(/https?:\/\/[^\s)<>`]+/g) ?? [])].filter(Boolean));
      for (const url of urls) run(db,'INSERT INTO evidence(asset_id,url,model,locator) VALUES(?,?,?,?)',
        a.asset_id,url,a.model ?? null,a.source_path ?? null);
    }
    verifyPreservation(db);
  });
  return counts;
}
export function legacyView(db) {
  const source = get(db,'SELECT * FROM source_snapshot');
  check(source, '缺少原始快照');
  return {
    ...JSON.parse(Buffer.from(source.payload).toString('utf8')),
    category_nodes: rows(db,'SELECT original FROM category_nodes WHERE ordinal IS NOT NULL ORDER BY ordinal').map(r => JSON.parse(r.original)),
    items: rows(db,'SELECT original FROM assets WHERE ordinal IS NOT NULL ORDER BY ordinal').map(r => JSON.parse(r.original))
  };
}
export function verifyPreservation(db) {
  const snapshot = get(db,'SELECT * FROM source_snapshot');
  check(snapshot && hash(snapshot.payload) === snapshot.json_sha256, '原始 JSON 哈希错误');
  const {data,items,counts} = inspect(snapshot.payload);
  check(json(data) === json(legacyView(db)), '历史记录往返不一致');
  for (const a of items.filter(item => item.stage === 'spec')) {
    const s = get(db,'SELECT * FROM spec_versions WHERE asset_id=? AND version=1', a.asset_id);
    check(s && Buffer.from(s.markdown).equals(Buffer.from(a.markdown)) && s.sha256 === hash(a.markdown) &&
      s.raw_qcode === a.spec_qcode && s.source_path === a.source_path && s.source_archive === a.source_archive,
    '原始规格不一致 ' + a.asset_id);
  }
  return counts;
}
