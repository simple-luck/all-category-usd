import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {get, hash, open} from '../tools/shared/legacy.mjs';
import {locateFeedback, readBundle} from '../tools/shared/production-bundle.mjs';

const runner = fileURLToPath(new URL('../tools/orchestration/production-pilot.mjs',import.meta.url));
const invoke = (...args) => JSON.parse(execFileSync(process.execPath,[runner,...args],{encoding:'utf8'}));

test('isolated C492 pilot resumes, reconciles counts, and rejects mismatched evidence or feedback', t => {
  function temp() {
    const dir = mkdtempSync(join(tmpdir(),'c492-test-'));
    t.after(() => {
      for (const entry of readdirSync(dir,{recursive:true,withFileTypes:true})) {
        if (entry.isFile()) chmodSync(join(entry.parentPath,entry.name),0o644);
      }
      rmSync(dir,{recursive:true,force:true});
    });
    return dir;
  }
  const a = temp(), b = temp(), runId = 'c492-test-resume';
  const root = join(a,runId);
  assert.deepEqual(invoke('run',a,runId,'--stop-after-stage'),{checkpoint:'candidates',registered:2});
  const resumed = invoke('run',a,runId);
  const fresh = invoke('run',b,'c492-test-fresh');
  assert.deepEqual(resumed.counts,fresh.counts);
  assert.deepEqual(resumed.counts,{registered:2,has_spec:1,candidate_approved:1,accepted:1,published:0});
  const first = readBundle(root);
  const second = readBundle(join(b,'c492-test-fresh'));
  assert.deepEqual(first.records,second.records);
  for (const file of ['source/synthetic-snapshot.json','quota.md','publish-preview.json','dedup-pair.json']) {
    assert.equal(hash(readFileSync(join(root,file))),hash(readFileSync(join(b,'c492-test-fresh',file))));
  }
  const spec = first.records.get('spec:synthetic_c492_bench@1');
  const feedback = {feedback_id:'example-feedback-only',production_run_id:runId,
    record_ids:[spec.record_id],binding:{spec_sha256:spec.spec_sha256}};
  assert.deepEqual(locateFeedback(root,feedback).records,[spec]);
  const feedbackPath = join(a,'feedback.jsonl');
  writeFileSync(feedbackPath,JSON.stringify(feedback)+'\n');
  assert.deepEqual(invoke('locate',root,feedbackPath,feedback.feedback_id).records,[spec]);
  assert.throws(() => locateFeedback(root,{...feedback,production_run_id:'different-run'}),/run 或记录/);
  assert.throws(() => locateFeedback(root,{...feedback,record_ids:['spec:synthetic_c492_bench@2']}),/未知记录/);
  assert.throws(() => locateFeedback(root,{...feedback,binding:{spec_sha256:'0'.repeat(64)}}),/正文绑定/);
  const keyCounts = () => {
    const db = open(join(a,runId+'.work','synthetic.sqlite'),{readOnly:true});
    try {
      return ['assets','spec_versions','reviews','publications'].map(table => get(db,'SELECT count(*) AS n FROM '+table).n);
    } finally { db.close(); }
  };
  assert.deepEqual(keyCounts(),[2,1,9,0]);
  const manifestPath = join(root,'manifest.json');
  const manifestHash = hash(readFileSync(manifestPath));
  assert.equal(invoke('run',a,runId).replayed,true);
  assert.deepEqual(keyCounts(),[2,1,9,0]);
  assert.equal(hash(readFileSync(manifestPath)),manifestHash);
  const evidence = join(root,'evidence','fixture.json');
  chmodSync(evidence,0o644);
  writeFileSync(evidence,'tampered');
  assert.throws(() => readBundle(root),/包文件哈希不符/);
});
