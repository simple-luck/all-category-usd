import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {extractSpecFeatures} from '../tools/shared/spec-review-features.mjs';

const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
test('真实铅笔 Spec 保留行号、几何、无关节证据和来源核验状态', () => {
  const markdown=read('../data/raw/specs/pencil_hexagonal.md');
  const features=extractSpecFeatures(markdown);
  const lines=markdown.split(/\r?\n/);
  assert.ok(features.geometry.mentions.some(x=>x.tag==='faceted_section'&&lines[x.line-1].includes('六棱')));
  assert.ok(features.moving_parts.mentions.some(x=>x.tag==='explicit_no_joints'));
  assert.ok(features.interactions.excerpts.every(x=>x.text===lines[x.line-1].trim()));
  assert.equal(features.sources.items[0].state,'unverified_spec_link');
  const [link]=features.sources.items;
  const verified=extractSpecFeatures(markdown,[{url:link.url,verified:1,locator:'目录第22页'}]);
  assert.equal(verified.sources.items.length,1);
  assert.equal(verified.sources.items[0].state,'historically_verified');
  assert.equal(verified.sources.items[0].locator,'目录第22页');
});

test('完整 P1.2 机器草案只改指定规则并保留禁用自动应用', () => {
  const base=JSON.parse(read('../docs/policies/review_policy_p1_1.yaml'));
  const draft=JSON.parse(read('../docs/policies/review_policy_p1_2.yaml'));
  assert.equal(draft.based_on,base.version);
  assert.equal(draft.auto_apply,false);
  assert.equal(draft.auto_pass,false);
  assert.deepEqual(draft.rules.map(x=>x.id),base.rules.map(x=>x.id));
  const affected=['TAX-01','TAX-02','IDENT-01'];
  assert.deepEqual(draft.rules.filter(x=>!affected.includes(x.id)),base.rules.filter(x=>!affected.includes(x.id)));
  for(const id of affected) {
    const rule=draft.rules.find(x=>x.id===id);
    assert.ok(!JSON.stringify(rule).includes('???'));
    assert.notDeepEqual(rule,base.rules.find(x=>x.id===id));
  }
});
