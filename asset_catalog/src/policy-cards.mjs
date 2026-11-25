import {readFileSync} from 'node:fs';
import {check,rows,run,json,transaction} from './legacy.mjs';
import {digest,loadPolicyManifest} from './audit-contract.mjs';

const cards=JSON.parse(readFileSync(new URL('../data/reviews/p2-policy-cards.json',import.meta.url),'utf8'));
export function approvedRules(db){
  const {manifest}=loadPolicyManifest();
  const grouped=new Map();
  for(const row of rows(db,"SELECT policy_id,payload FROM p2_policy_events WHERE status='approved'")){
    const event=JSON.parse(row.payload),card=cards.find(c=>c.id===row.policy_id);
    if(!card||event.card_hash!==digest(card)||event.policy_hash!==manifest.policy_hash)continue;
    const ids=grouped.get(card.rule)??new Set();
    for(const id of card.case_ids)ids.add(id);
    grouped.set(card.rule,ids);
  }
  return new Map([...grouped].map(([rule,ids])=>[rule,{status:'approved',policy_hash:manifest.policy_hash,
    applies:card=>ids.has(card.case_id)}]));
}
export function policyCards(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS p2_policy_events (
    id INTEGER PRIMARY KEY, policy_id TEXT NOT NULL, revision INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft','submitted','approved')), reviewer TEXT NOT NULL,
    payload TEXT NOT NULL CHECK(json_valid(payload)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(policy_id,revision))`);
  const {manifest}=loadPolicyManifest();
  const list=()=>cards.map(card=>({...card,policy_version:manifest.policy_version,policy_hash:manifest.policy_hash,
    card_hash:digest(card),events:rows(db,'SELECT * FROM p2_policy_events WHERE policy_id=? ORDER BY revision',card.id)
      .map(row=>({...row,payload:JSON.parse(row.payload)}))}));
  function save(input,reviewer,canApprove=false){
    return transaction(db,()=>{
      const card=list().find(item=>item.id===input.policy_id);
      check(card&&card.card_hash===input.card_hash&&card.policy_hash===input.policy_hash,'Policy card version changed');
      const latest=card.events.at(-1);
      check((latest?.revision??0)===input.revision,'Policy revision changed');
      check(latest?.status!=='approved','Approved policy already reusable');
      check(['draft','submitted','approved'].includes(input.status)&&card.options.includes(input.choice),'Invalid policy choice');
      check(input.status!=='approved'||(canApprove&&latest?.status==='submitted'&&
        latest.payload.rule_text===input.choice&&input.choice!=='待补证'),'Owner and matching submitted choice required');
      run(db,'INSERT INTO p2_policy_events(policy_id,revision,status,reviewer,payload) VALUES(?,?,?,?,?)',
        card.id,input.revision+1,input.status,reviewer,json({rule_text:input.choice,constraints:{option:card.options.indexOf(input.choice)},
          scope:card.scope,exceptions:card.exceptions,examples:card.examples,source:card.source,rule:card.rule,
          policy_version:card.policy_version,policy_hash:card.policy_hash,card_hash:card.card_hash,prior_event:latest?.id??null,
          note:String(input.note??'').slice(0,2000)}));
      return list().find(item=>item.id===card.id);
    });
  }
  return {list,save};
}
