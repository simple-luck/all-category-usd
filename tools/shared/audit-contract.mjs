import {readFileSync} from 'node:fs';
import {check,hash} from './legacy.mjs';

export const digest = value => hash(JSON.stringify(value, (_, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item));
export const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const policyRoot = new URL('../../docs/policies/',import.meta.url);
const read = url => JSON.parse(readFileSync(url,'utf8'));

export function loadPolicyManifest(root=policyRoot) {
  const manifest=read(new URL('ACTIVE_POLICY_MANIFEST.json',root));
  function load(file,version,expected){
    check(/^review_policy[a-z0-9_]*\.yaml$/.test(file),'Invalid policy path');
    const bytes=readFileSync(new URL(file,root));
    const policy=JSON.parse(bytes);
    check(hash(bytes)===expected && policy.version===version,'Policy bytes or version do not match manifest');
    return policy;
  }
  const policy=load(manifest.policy_file,manifest.policy_version,manifest.policy_hash);
  const historical=Object.fromEntries(Object.entries(manifest.historical).map(([version,item])=>
    [version,load(item.file,version,item.policy_hash)]));
  check(manifest.approval_status==='draft' && manifest.approval_record===null &&
    policy.auto_pass===false && policy.auto_apply===false,'P2 active policy must remain a non-applying draft');
  return {manifest,policy,historical};
}

export function freezeCase(card, manifest, evidence=[]) {
  check(card?.case_id && manifest.task_types.includes(card.task_type) && sha(card.db_snapshot_hash),'Incomplete case');
  const ids=evidence.map(e=>e.id);
  check(ids.every(x=>typeof x==='string'&&x)&&new Set(ids).size===ids.length,'Evidence IDs must be unique');
  const spec=card.spec_sha256_if_any??null;
  check(spec===null||sha(spec),'Invalid Spec hash');
  return {case_id:card.case_id,task_type:card.task_type,split:card.split,snapshot_hash:card.db_snapshot_hash,
    policy_version:manifest.policy_version,policy_hash:manifest.policy_hash,evidence_hash:digest(evidence),
    spec_sha256:spec,case_hash:digest(card)};
}

export function requireBinding(actual,expected) {
  for(const [key,value] of Object.entries(expected)){
    check(Object.hasOwn(actual??{},key)&&actual[key]===value,'Incompatible audit binding: '+key);
  }
}

export function bindingKind(record) {
  return record?.binding&&['case_hash','snapshot_hash','policy_hash','evidence_hash'].every(key=>sha(record.binding[key]))
    ? 'versioned' : 'historical_unbound';
}
