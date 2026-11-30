import {check} from './legacy.mjs';
import {validSlug} from './policy.mjs';

const overallFields = {dimensions:'整机尺寸', datum:'坐标与尺寸基准'};
const partFields = {
  shape:'形状与几何', dimensions:'尺寸', placement:'位置与朝向', material:'材质',
  color:'颜色', finish:'纹理与表面处理', connection:'连接与配合', motion:'固定或活动方式'
};
const endPunctuation = /[。！？；，、.!?;]+$/u;
const sentence = value => value.trim().replace(endPunctuation,'')+'。';
const phrase = value => value.trim().replace(endPunctuation,'');
const optionalFields = new Set(['material','color','finish']);
const gapHeading = '## 建模待核项';
const singleLine = value => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value);
const dimension = /\d(?:\.\d+)?\s*(?:mm|毫米)(?![a-z])/i;

export function hasModelingGaps(markdown) {
  return Buffer.from(markdown).toString('utf8').split(/\r?\n/).some(line => line.trimEnd() === gapHeading);
}

export function renderModeling({overall, components, sourceIds, unknowns, notes, assetId, draft}) {
  const gaps = [...unknowns];
  const estimates = new Set();
  function readFields(object, fields, context) {
    const result = {};
    for (const [key,label] of Object.entries(fields)) {
      const field = object?.[key];
      if (field == null) {
        if (!optionalFields.has(key)) gaps.push(context+' · '+label);
        continue;
      }
      check(singleLine(field.value) && !/^(?:未知|待核|待测|无资料|N\/A)\.?$/i.test(field.value.trim()) &&
        Array.isArray(field.source_ids) && field.source_ids.length > 0 &&
        field.source_ids.every(id=>sourceIds.has(id)), assetId+' '+context+' '+label+' 缺少有效内容或来源');
      check(key !== 'dimensions' || dimension.test(field.value), assetId+' '+context+' '+label+' 需要毫米数值');
      if (key === 'dimensions' && field.estimate !== undefined) {
        const intervals=[...field.value.matchAll(/(\d+(?:\.\d+)?)\s*(?:–|—|-|至)\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/gi)];
        check(intervals.length > 0 && intervals.every(([,low,high])=>Number(low)>0 && Number(high)>Number(low)),
          assetId+' '+context+' '+label+' 的估算需要正数毫米区间');
      }
      check(field.estimate === undefined || singleLine(field.estimate),
        assetId+' '+context+' '+label+' 的估算需要填写依据');
      if (field.estimate) estimates.add(phrase(field.estimate));
      result[key] = (field.estimate ? '估算' : '')+phrase(field.value);
    }
    return result;
  }

  check(components == null || Array.isArray(components), assetId+' 的 components 必须为数组');
  const partIds = new Set();
  const {dimensions,datum} = readFields(overall,overallFields,'整机');
  const parts = (components ?? []).map(part => {
    check(validSlug(part?.id) && singleLine(part.name) && !partIds.has(part.id),
      assetId+' 的部件 ID 或名称无效，或部件重复');
    partIds.add(part.id);
    const detail = readFields(part,partFields,part.name);
    const attributes = [detail.shape,detail.dimensions,detail.placement,
      detail.material && '材质为'+detail.material,detail.color && '颜色为'+detail.color,detail.finish,
      detail.connection,detail.motion].filter(Boolean);
    return sentence([part.name,...new Set(attributes)].join('，'));
  });
  // An explicit empty array describes a single body with no separate major components.
  if (components == null) gaps.push('部件清单未确认');
  check(draft || !gaps.length, assetId+' 建模细节缺失：'+gaps.join('、')+'。仅供补证时使用 --draft');
  return {
    description: [dimensions && sentence('整机'+dimensions),datum && sentence(datum),...parts].filter(Boolean).join(''),
    constraintNotes: [...notes,...(estimates.size ? ['尺寸估算依据为'+[...estimates].join('、')] : [])],
    gaps,
    appendix: gaps.length ? '\n\n'+gapHeading+'\n\n'+gaps.map(gap=>'- '+gap).join('\n') : ''
  };
}

