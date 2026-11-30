import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {open,hash,rows,check,write} from '../shared/legacy.mjs';
import {workbook} from '../shared/review-workbench.mjs';
import {csv} from '../shared/proposals.mjs';

const base='data/reports/agent-review/';
const output=base+'p1';
const snapshotPath=base+'p0/catalog.sqlite';
const db=open(snapshotPath,{readOnly:true});
const ledger=open(output+'/review.sqlite',{readOnly:true});
try {
  const active=[...workbook(ledger,db,hash(readFileSync(snapshotPath))).values()];
  const revised=new Map(active.map(c=>[c.original_case_id??c.case_id,c]));
  const originals=rows(ledger,'SELECT card_json FROM audit_cases ORDER BY case_id').map(x=>JSON.parse(x.card_json));
  const notes=originals.map(c=>{
    const rec=revised.get(c.case_id), replaced=rec.case_id!==c.case_id;
    const context=c.contexts[0];
    const title=c.contexts.map(x=>x.asset?.title??x.category.name).join(' / ');
    const sources=c.contexts.reduce((n,x)=>n+x.evidence.length,0);
    let rule, fit, difficulty, gap, decision='保留';
    switch(c.task_type){
    case 'CATEGORY_SEMANTICS':
      rule='TAX-01 / TAX-02';
      fit=context.category.kind==='legacy_subtype'?'可测试历史子类与现行类型的边界':
        context.children.length?'可测试导航和可交付类型的分界':'可测试对象是否有稳定的主分类';
      difficulty=context.children.length||context.category.kind==='legacy_subtype'?'边界':'普通分类判定';
      gap=sources?'核对关联物品的证据是否代表整个类型':'缺直接实物资料时只评目录逻辑，语义待补证';
      if(['C021','C059','C072'].includes(context.category.id)){difficulty='笔类边界';gap='补真实对象的材料、成形或出墨机制，目录现状无权替代结论';}
      break;
    case 'SCOPE_BOUNDARY':
      rule='SCOPE-01 / SCOPE-02 / SCOPE-03';
      fit=context.asset?'可测试实物范围与独立交付身份':'可测试范围边界，但分类名只能给背景';
      difficulty=c.risk_tags.length>1?'范围边界':'基础范围';
      gap=(context.asset?.traits?'主体属性已入库，仍需核实':'缺结构化材料和关键交互')+'；补产品定义、拆分和计数依据';
      if(!context.asset&&!sources)decision='保留作待补证';
      break;
    case 'QCODE_VALIDITY': {
      rule='Q-01 / Q-02';
      const q=new Set(context.q_mappings.map(x=>x.qcode).filter(Boolean));
      fit=q.size>1?'可以测试多个候选或来源冲突':q.size===1?'可核对单一实体的语义':'适合测试无证据时的弃权';
      difficulty=q.size>1?'冲突':q.size?'普通核验':'待查证';
      gap=q.size?'复核实体描述和交付适用对象':'缺候选 Q；不得猜测';
      break;
    }
    case 'ASSET_DEDUP_VARIANT': {
      rule='IDENT-01';
      const [a,b]=c.contexts;
      const sameType=a.asset?.legacy_leaf_id===b.asset?.legacy_leaf_id;
      fit=sameType?'同类型，可比较实际机构与可建模差异':'明显跨类型，主要测试负例或避免把共用资料当同物';
      difficulty=sameType?'困难机构对比':'简单负例';
      gap=sameType?'有实物线索，仍需核来源、结构和身份是否一致':'对真正的同物改名、状态变化或跨批次重复覆盖有限';
      decision=replaced?'建议替换并用于 P1.1 工作台':sameType?'保留困难对照':'保留负例；后续优先补困难真样本';
      break;
    }
    case 'SPEC_QA':
      rule='SPEC-01 / GATE-01';
      fit='可定位当前正文、建模缺项与交互约束';
      difficulty=(c.risk_tags.length>2||c.stratum==='counterexample')?'机构与物理边界':'常规规格核对';
      gap='有正文与哈希；材料、尺寸或运动的外部事实仍按来源逐项复核';
      break;
    }
    return {原案例:c.case_id,名称:title,阶段:c.split,原难度:c.stratum,复核难度:difficulty,
      验证的规则:rule,证据与适用性:fit+'，库内引用 '+sources+' 条',存在的问题:gap,建议:decision,
      替换后案例:replaced?rec.case_id:'',替换理由:replaced?rec.reason:''};
  });
  const splits=new Map();
  for(const c of active){
    const keys=c.contexts.flatMap(x=>x.asset?['asset:'+x.asset.id]:['category:'+x.category.id]);
    for(const key of keys){
      if(!splits.has(key))splits.set(key,new Set());
      splits.get(key).add(c.split);
    }
  }
  const leakage=[...splits].filter(([,v])=>v.size>1);
  check(!leakage.length,'出现跨分割重复审核主体');
  const fields=Object.keys(notes[0]);
  csv(join(output,'gold-case-audit-development.csv'),notes.filter(r=>r.阶段!=='holdout'),fields);
  csv(join(output,'holdout','gold-case-audit.csv'),notes.filter(r=>r.阶段==='holdout'),fields);
  const counts=Object.fromEntries([...new Set(active.map(c=>c.task_type))].map(t=>[t,active.filter(c=>c.task_type===t).length]));
  const splitCounts=Object.fromEntries([...new Set(active.map(c=>c.split))].map(t=>[t,active.filter(c=>c.split===t).length]));
  const changes=notes.filter(r=>r.替换后案例&&r.阶段!=='holdout');
  const blindChanges=notes.filter(r=>r.替换后案例&&r.阶段==='holdout').length;
  const lines=[
    '# Gold Case 选择质量审计','',
    '逐条检查 '+notes.length+' 个原卡片，记录实际任务、难度、现有证据、缺口和建议。旧案例、标签与 Agent 结果均保留，P1.1 工作台替换 '+changes.length+' 个开发对照及 '+blindChanges+' 个保留对照，使用新案例 ID。','',
    '## 开发对照建议替换','',
    '| 原案例 | 替换后的真实记录 | 理由 | 验证规则 |','| --- | --- | --- | --- |',
    ...changes.map(c=>'| '+[c.名称,c.替换后案例,c.替换理由,c.验证的规则].join(' | ')+' |'),'',
    '保留不同出粉机构的两台磨豆机和不同进料结构的两台华夫饼机。这两组能比较同类物品的真实机构差异。铅笔与卷笔刀等简单负例可校验同一说明书不能证明同物；其余简单负例优先等同款实证后再替换。','',
    '库内尚缺可确认的同一实体跨品牌或批次重复、只变颜色或状态、整件与其组件配对的标注样本；保留为补证缺口。同一来源的两个记录只能作为线索。','',
    '## 分割检查','',
    '任务配额 分类 '+counts.CATEGORY_SEMANTICS+'、范围 '+counts.SCOPE_BOUNDARY+'、Q '+counts.QCODE_VALIDITY+
      '、去重 '+counts.ASSET_DEDUP_VARIANT+'、Spec '+counts.SPEC_QA+'。'+
      '分割 定标 '+splitCounts.definition+'、校准 '+splitCounts.calibration+'、盲测 '+splitCounts.holdout+'。',
    '当前直接审核的主体键跨分割重叠 '+leakage.length+' 个。目录上下文、同一类型、同一家厂商或共用说明书仍可能横跨分组；盲测不得读取答案或旧意见，试验结果应记录这一局限。盲测审查清单放在既有独立目录，HTTP 缺密钥时不可访问。','',
    '[开发集逐条结果](gold-case-audit-development.csv)。盲测逐条结论由保管人在既有 holdout 目录读取。',''
  ];
  write(join(output,'GOLD_CASE_AUDIT.md'),lines.join('\n'));
  console.log(JSON.stringify({audited:notes.length,replaced:changes.length+blindChanges,counts,splitCounts,leakage}));
} finally {ledger.close();db.close();}
