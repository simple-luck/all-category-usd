import {readFileSync} from 'node:fs';
import {check, hash} from '../../tools/shared/legacy.mjs';
import {digest} from '../../tools/shared/audit-contract.mjs';
import {parseSpec} from '../../tools/shared/policy.mjs';

const path = new URL('../references/bulk-asset-spec-requirements.md',import.meta.url);

export function loadSpecReference() {
  const bytes = readFileSync(path);
  const source = bytes.toString('utf8').replaceAll('\r\n','\n');
  const appendix = source.split(/^### 具体示例[ \t]*$/m)[1];
  check(appendix,'参考文件缺少 Spec 示例章节');
  const examples = [];
  for (const match of appendix.matchAll(/^#### ([^\n]+)\n\s*^```(?:md|markdown)[ \t]*\n([\s\S]*?)^```[ \t]*$/gm)) {
    const [,title,markdown] = match;
    const {meta,errors} = parseSpec(Buffer.from(markdown));
    check(meta.asset_name && meta.asset_type && meta.category && meta.qcode,'参考样例缺少元数据 '+title);
    examples.push({title,asset_name:meta.asset_name,markdown,production_format_notes:errors});
  }
  check(examples.length > 0 && new Set(examples.map(e=>e.asset_name)).size === examples.length,
    'Spec 参考示例缺失或标识重复');
  const guide = {source:'b-independent-evaluation/references/bulk-asset-spec-requirements.md',source_sha256:hash(bytes),
    guidance:'这些是负责人认可的合格写法。对照待审物品的外形、尺寸、部件、交互、支撑与运动约束是否足以建模。' +
      '样例用于说明写作标准；个案事实须由待审对象自身证据支持。前置元数据中的去重 tag 为可选字段。' +
      '请分别说明内容质量与格式检查结果：关键约束也可能写在交互段内。',
    examples};
  return {guide,sha256:digest(guide)};
}

// Only model requests get the examples. Human reference and evidence ledgers keep their own inputs.
export function withSpecReference(input,reference) {
  if (!input.card.spec_reference_sha256) return input;
  reference ??= loadSpecReference();
  check(reference.sha256===input.card.spec_reference_sha256, 'Spec 参考标准已变更，请使用对应版本或重新冻结案例');
  return {...input,spec_reference:reference.guide};
}
