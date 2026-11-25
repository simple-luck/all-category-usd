export function assessFacts(facts, evidence) {
  const sources=new Map(evidence.map(item=>[item.id,item]));
  return facts.map(fact=>{
    const refs=[...new Set(fact.evidence_ids)].map(id =>{
      const source=sources.get(id);
      let web=false;
      try { web=['https:','http:'].includes(new URL(source?.url).protocol); } catch {}
      const local=source?.source_kind==='sqlite_snapshot'&&source.locator&&source.url?.startsWith('urn:asset-catalog:sqlite:');
      const exists=Boolean(source&&(web||local)&&source.retrieved_at&&source.document_id&&
        source.retrieval_status==='retrieved');
      const judgment=source?.support?.find(x=>x.fact_id===fact.id&&x.statement===fact.statement);
      let support='unverified';
      if(exists && judgment?.reviewer && judgment.locator && judgment.excerpt &&
        ['supported','unrelated','contradicted'].includes(judgment.status)) support=judgment.status;
      return {id,exists,support};
    });
    return {id:fact.id,refs,state:refs.some(r=>['unrelated','contradicted'].includes(r.support))?'conflicting':
      refs.some(r=>r.support==='supported')?'supported':'needs_evidence'};
  });
}

export function wikidataFact(record, projectMapping) {
  return {entity_id:record?.qcode??null,exists:record?.found===true||record?.status==='pending_review'&&record?.retrieved_at?true:record?.found===false?false:null,
    label:record?.label??null,description:record?.description??null,
    instance_of:record?.instance_of??[],subclass_of:record?.subclass_of??[],
    relation:projectMapping?.relation??'unknown',approved:Boolean(projectMapping?.approval_record)};
}
