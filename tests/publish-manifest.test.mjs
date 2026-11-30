import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {get, open} from '../tools/shared/legacy.mjs';

const runner = fileURLToPath(new URL('../tools/orchestration/production-pilot.mjs',import.meta.url));
const cli = fileURLToPath(new URL('../tools/catalog.mjs',import.meta.url));

test('actual publish can require the exact reviewed preview manifest', t => {
  const dir = mkdtempSync(join(tmpdir(),'c492-publish-manifest-'));
  t.after(() => {
    for (const entry of readdirSync(dir,{recursive:true,withFileTypes:true})) {
      if (entry.isFile()) chmodSync(join(entry.parentPath,entry.name),0o644);
    }
    rmSync(dir,{recursive:true,force:true});
  });
  const runId = 'manifest-check';
  execFileSync(process.execPath,[runner,'run',dir,runId]);
  const db = join(dir,runId+'.work','synthetic.sqlite');
  const publish = (...args) => spawnSync(process.execPath,[cli,'publish','--db',db,...args],{encoding:'utf8'});
  const previewPath = join(dir,'preview.json');
  assert.equal(publish('--dry-run','--report',previewPath).status,0);
  const preview = JSON.parse(readFileSync(previewPath,'utf8'));
  const [row] = preview.manifest;
  assert.equal(preview.manifest.length,1);
  const target = join(dir,'out');
  const expect = join(dir,'expected.json');
  const count = () => {
    const connection = open(db,{readOnly:true});
    try { return get(connection,'SELECT COUNT(*) n FROM publications').n; }
    finally { connection.close(); }
  };

  for (const manifest of [
    [],
    [{...row,sha256:'0'.repeat(64)}],
    [{...row,source_ids:[]}],
    [row,{...row,asset_id:'extra'}]
  ]) {
    writeFileSync(expect,JSON.stringify({manifest}));
    const result = publish('--out',target,'--expect-manifest',expect);
    assert.equal(result.status,1);
    assert.match(result.stderr,/非空 manifest|清单与已核对的预演不一致/);
    assert.equal(existsSync(target),false);
    assert.equal(count(),0);
  }
  const reorderedRow = Object.fromEntries(Object.entries(row).reverse());
  writeFileSync(expect,JSON.stringify({manifest:[reorderedRow]}));
  for (let run=0; run<2; run++) {
    const result = publish('--out',target,'--expect-manifest',expect);
    assert.equal(result.status,0,result.stderr);
    assert.equal(count(),1);
    assert.deepEqual(JSON.parse(readFileSync(join(target,'manifest.json'),'utf8')),[row]);
  }
});

