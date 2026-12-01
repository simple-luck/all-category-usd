import {validQ} from '../../tools/shared/legacy.mjs';

const colors = new Set([
  'BLACK','WHITE','GRAY','GREY','SILVER','GOLD','RED','ORANGE','YELLOW','GREEN',
  'BLUE','PURPLE','PINK','BROWN','BEIGE','NAVY','CYAN','MAGENTA','TEAL','VIOLET',
]);
const placeholders = new Set(['XXX','UNKNOWN','UNSPECIFIED','NA','N_A']);
const states = new Set(['OPEN','CLOSED']);

export function parseDedupTag(raw, approvedQ, markdownQ) {
  const tag = typeof raw === 'string' ? raw.trim() : null;
  const result = {key:null, tokens:[], tag, error:null};
  if (raw == null) return result;
  if (!tag || tag.length > 256 || !/^Q[1-9][0-9]*(?:-[A-Z0-9]+(?:_[A-Z0-9]+)*)+$/i.test(tag)) {
    return {...result, error:'tag 格式应为 Q编号-特征，可用下划线连接同一特征内的词。'};
  }

  const [qcode, ...parts] = tag.toUpperCase().split('-');
  if (qcode !== markdownQ || (approvedQ && qcode !== approvedQ)) {
    return {...result, error:'tag 的 Q 编号与 Spec 的 qcode 或核准交付 Q 不符。'};
  }
  const features = parts.filter(part =>
    !colors.has(part.replace(/^(?:DARK|LIGHT)_/,'')) && !placeholders.has(part) && !states.has(part));
  result.tokens = [...new Set(features)].sort();
  if (validQ(approvedQ) && result.tokens.length) result.key = [approvedQ,...result.tokens].join('-');
  return result;
}
