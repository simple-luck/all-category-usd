import {readFileSync} from 'node:fs';
import {check,get,hash,json,rows,run,transaction,validQ,verifyPreservation} from './legacy.mjs';
import {graphErrors} from './policy.mjs';

const readInput=(folder,file)=>readFileSync(new URL('../../data/'+folder+'/'+file,import.meta.url),'utf8');
const defaultRevision='tree_review_20261122';

export function migrateTreeReview(db,{apply=false,revision=defaultRevision}={}) {
  check(/^[a-z][a-z0-9_]*$/.test(revision),'无效迁移文件名');
  const baseline=verifyPreservation(db);
  check(!graphErrors(db).length,'当前分类树或引用存在错误');
  const schema=readInput('migrations',revision+'.sql');
  const source=readInput('reviews',revision+'.json');
  const plan=JSON.parse(source);
  const reviewInput=(key,defaultFile)=>{
    const file=plan.inputs?.[key] ?? defaultFile;
    check(/^[a-z][a-z0-9_]*\.tsv$/.test(file),'无效审查输入文件名 '+key);
    return readInput('reviews',file);
  };
  const families=reviewInput('families','family_rules.tsv');
  const proposals=reviewInput('proposals','structural_cases.tsv');
  const overlaps=reviewInput('overlaps','overlap_cases.tsv');
  const fingerprint=hash(json([schema,source,families,proposals,overlaps]));
  const familyRows=families.trimEnd().split(/\r?\n/).map(line=>line.split('\t'));
  const proposalRows=proposals.trimEnd().split(/\r?\n/).map(line=>line.split('\t'));
  const overlapRows=overlaps.trimEnd().split(/\r?\n/).map(line=>line.split('\t'));
  function inspect() {
    const hasLedger=get(db,"SELECT name FROM sqlite_schema WHERE type='table' AND name='taxonomy_revisions'");
    const prior=hasLedger && get(db,'SELECT input_sha256 FROM taxonomy_revisions WHERE revision_id=?',plan.revision);
    check(!prior || prior.input_sha256===fingerprint,'该版本已登记，修改规则请创建后续版本');
    if (prior) return {prior,changes:rows(db,`SELECT details FROM taxonomy_revision_notes
      WHERE revision_id=? AND kind='structure_change' ORDER BY category_id`,plan.revision).map(r=>JSON.parse(r.details))};
    const nodes=new Map(rows(db,'SELECT id,name,kind,parent_id,status FROM category_nodes').map(c=>[c.id,c]));
    const changes=plan.changes.map(d=>{
      const before=nodes.get(d.id);
      check(before && (!d.target || nodes.has(d.target)),'迁移节点或映射目标不存在 '+d.id);
      check(before.parent_id===d.oldParent,'当前父级已发生变化 '+d.id);
      const parent=d.parent ?? before.parent_id;
      check((!parent && !before.parent_id || nodes.has(parent) && parent!==d.id) &&
        Boolean(parent)===Boolean(before.parent_id),'新父级无效或顶层目录发生变化 '+d.id);
      check(before.status!=='approved' ||
        (d.kind ?? before.kind)===before.kind && (d.name ?? before.name)===before.name,
      '已批准类型的语义变化需要重新审查 '+d.id);
      if (d.target && d.target!==d.id) check(!get(db,`SELECT id FROM assets
        WHERE legacy_leaf_id=? OR primary_category_id=? LIMIT 1`,d.id,d.id),'存在款式，需要单独核对迁移 '+d.id);
      return {id:d.id,before,after:{...before,parent_id:parent,kind:d.kind ?? before.kind,name:d.name ?? before.name},
        target:d.target ?? d.id,subtype:d.subtype ?? null,reason:d.reason};
    });
    check(new Set(changes.map(c=>c.id)).size===changes.length,'迁移计划含重复节点');
    for (const c of changes) nodes.set(c.id,c.after);
    for (const c of changes) {
      const seen=new Set();
      for (let id=c.id; id; id=nodes.get(id)?.parent_id) {
        check(!seen.has(id),'预演发现分类循环 '+c.id);
        seen.add(id);
      }
      if (c.target!==c.id) {
        check(nodes.get(c.target)?.kind==='object_type','归并目标须为物品类型 '+c.target);
      }
    }
    return {prior,changes};
  }
  const evidence=proposalRows.filter(([, , , ,q,relation])=>validQ(q) && relation && !relation.startsWith('反例'));
  const report=state=>({revision:plan.revision,input_sha256:fingerprint,baseline,changes:state.changes,
    family_notes:familyRows.length,proposal_notes:proposalRows.length,overlap_notes:overlapRows.length,
    pending_q_candidates:evidence.length,state:state.prior ? 'already_applied' : apply ? 'applied' : 'preview'});
  if (!apply) return report(inspect());
  return transaction(db,()=>{
    const state=inspect();
    if (state.prior) return report(state);
    db.exec(schema);
    run(db,'INSERT INTO taxonomy_revisions(revision_id,input_sha256,approval_basis) VALUES(?,?,?)',
      plan.revision,fingerprint,plan.approval_basis);
    const note=(id,kind,details)=>run(db,'INSERT INTO taxonomy_revision_notes VALUES(?,?,?,?)',
      plan.revision,id,kind,json(details));
    for (const [id,boundary] of familyRows) note(id,'family_boundary',{boundary});
    for (const [id,action,target,boundary,q,relation,url] of proposalRows) note(id,'proposal',{
      action,target,boundary,q:q || null,relation,url,review_status:'pending_for_unresolved_scope_or_q'
    });
    for (const [a,b,signal,recommendation] of overlapRows) {
      const [left,right]=[a,b].sort();
      run(db,'INSERT INTO taxonomy_revision_overlaps VALUES(?,?,?,?,?)',plan.revision,left,right,signal,recommendation);
    }
    for (const c of state.changes) {
      note(c.id,'structure_change',c);
      run(db,'UPDATE category_nodes SET name=?,kind=?,parent_id=? WHERE id=?',
        c.after.name,c.after.kind,c.after.parent_id,c.id);
      const reviewId=Number(run(db,`INSERT INTO reviews(subject,subject_id,decision,reviewer,reason,rule_version,details)
        VALUES('category_mapping',?,'approved','user-confirmed',?,?,?)`,c.id,c.reason,plan.revision,json(c)).lastInsertRowid);
      const action=c.target!==c.id ? 'merge_to_subtype' :
        c.before.parent_id!==c.after.parent_id ? 'move' : 'keep';
      const result=run(db,`UPDATE category_mappings SET approved_action=?,approved_target=?,approved_subtype=?,review_id=?
        WHERE legacy_id=?`,action,c.target,c.subtype,reviewId,c.id);
      check(result.changes===1,'缺少历史映射行 '+c.id);
    }
    for (const [id,,, ,q,relation,url] of evidence) {
      const target=state.changes.find(c=>c.id===id)?.target ?? id;
      run(db,`INSERT INTO q_mappings(category_id,qcode,origin,relation,evidence_url,evidence_description)
        VALUES(?,?,'tree_review_candidate','unknown',?,?) ON CONFLICT DO NOTHING`,target,q,url,relation);
    }
    check(!graphErrors(db).length,'迁移后分类树或引用存在错误');
    verifyPreservation(db);
    return report(state);
  });
}
