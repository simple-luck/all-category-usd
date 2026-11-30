import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const die = message => { throw new Error(message); };
const esc = text => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const { values: o } = parseArgs({ options: {
  batch: { type: 'string' },
  id: { type: 'string' },
  limit: { type: 'string' },
  answer: { type: 'string' },
  'dry-run': { type: 'boolean' },
}});
if (!o.batch) die('用法：node tools/evidence/close-gaps.mjs --batch <id> [--id <asset>] [--limit n] [--answer <verdicts.json>] [--dry-run]');

const batchDir = join(root, 'data', 'batches', o.batch);
const taskPath = join(batchDir, 'task.json');
const ledgerPath = join(batchDir, 'ledger.ndjson');
for (const path of [taskPath, ledgerPath]) if (!existsSync(path)) die(`批次 ${o.batch} 缺少 ${relative(root, path)}`);

const task = read(taskPath);
const ledger = readFileSync(ledgerPath, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
const writeLedger = rows => {
  const temporary = ledgerPath + '.tmp';
  writeFileSync(temporary, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  renameSync(temporary, ledgerPath);
};

const MECHANICAL = [
  { zh: '止挡', terms: ['stop', 'detent', 'positive stop'] },
  { zh: '限位', terms: ['limit', 'limiter', 'limiting'] },
  { zh: '铰链', terms: ['hinge'] },
  { zh: '合页', terms: ['hinge'] },
  { zh: '枢轴', terms: ['pivot'] },
  { zh: '闩锁', terms: ['latch', 'catch'] },
  { zh: '扣合', terms: ['snap', 'click'] },
  { zh: '行程', terms: ['travel', 'range of motion'] },
  { zh: '角度', terms: ['angle', 'degrees'] },
  { zh: '尺寸', terms: ['dimensions', 'measurements', 'size'] },
  { zh: '开向', terms: ['opening direction', 'reversible'] },
  { zh: '碰撞', terms: ['collision', 'clearance'] },
  { zh: '连杆', terms: ['linkage', 'link arm'] },
  { zh: '摆臂', terms: ['arm'] },
  { zh: '折叠', terms: ['fold', 'folding', 'foldable'] },
  { zh: '弹簧', terms: ['spring'] },
  { zh: '磁吸', terms: ['magnet', 'magnetic'] },
];

const keywordsOf = row => {
  const text = (row.gaps ?? []).join('；');
  if (!text) {
    return MECHANICAL.filter(keyword => ['铰链', '止挡', '尺寸', '角度', '折叠'].includes(keyword.zh));
  }
  const hits = MECHANICAL.filter(keyword => text.includes(keyword.zh));
  return hits.length ? hits.slice(0, 5) : [{ zh: '规格', terms: ['specification', 'dimensions', 'features'] }];
};

const questionOf = row => {
  const gaps = (row.gaps ?? []).filter(Boolean);
  if (gaps.length) return `以下缺口是否已由本来源证实并可直接写入规格：${gaps.join('；')}`;
  return '这款的建模要素是否可从本来源确认：铰链位置与形式、开合角度、止挡或限位结构、主要外形尺寸？';
};

const stripHtml = html => html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ')
  .trim();

const passagesOf = (text, keywords, limit = 8) => {
  const results = [];
  for (const keyword of keywords) {
    for (const term of keyword.terms) {
      const index = text.toLowerCase().indexOf(term.toLowerCase());
      if (index < 0) continue;
      results.push({
        term: keyword.zh,
        matched: term,
        locator: `关键词 ${keyword.zh} / 「${term}」第 ${index} 字符附近`,
        text: text.slice(Math.max(0, index - 90), index + term.length + 110).trim(),
      });
      break;
    }
    if (results.length >= limit) break;
  }
  return results;
};

async function retrieve(url, evidenceDir) {
  let target = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    if (!/^https?:$/.test(target.protocol)) die(`不支持的协议 ${target.protocol}`);
    const response = await fetch(target, { signal: AbortSignal.timeout(20000), redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (compatible; asset-catalog-evidence)' } });
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      await response.body?.cancel();
      target = new URL(response.headers.get('location'), target);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) die('页面超过 8 MiB');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    const digest = hash(bytes);
    const stored = join(evidenceDir, digest.slice(0, 16) + '.source');
    writeFileSync(stored, bytes);
    return {
      bytes, stored, sha256: digest,
      url, final_url: target.href,
      kind: bytes.subarray(0, 5).toString() === '%PDF-' ? 'pdf' : 'html',
      fetched_at: new Date().toISOString(),
    };
  }
  throw new Error('重定向过多');
}

function textOf(page) {
  if (page.kind === 'pdf') {
    const converted = spawnSync('pdftotext', ['-layout', '-', '-'], { input: page.bytes, encoding: 'utf8', maxBuffer: 4_000_000 });
    if (converted.status !== 0) return { text: '', note: 'PDF 已存证，但本机无 pdftotext；请人工阅读存证文件或安装 poppler' };
    return { text: converted.stdout.replace(/\s+/g, ' ').trim(), note: null };
  }
  const html = page.bytes.toString('utf8');
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
  return { text: stripHtml(main), note: null };
}

const budgets = {
  sources: Number(task.budget?.evidence_sources_per_asset ?? 3),
  pages: Number(task.budget?.evidence_pages_per_asset ?? 6),
};
const rules = [
  '止挡必须写成机械限位或明确结构，不可写「有阻尼感」「较紧」等主观描述',
  '角度、尺寸、厚度必须给数值，不可写「约莫」「适中」',
  '结论必须能回指到具体来源与位置（url + 页码/图号 + 原文摘录）',
  '无法从来源确认时，明确写 unresolved，不得推断补全',
];

if (o.answer) {
  const answers = read(resolve(o.answer));
  if (!Array.isArray(answers)) die('答案文件必须是数组');
  const byId = new Map(answers.map(item => [item.asset_id, item]));
  let changed = 0;
  const updated = ledger.map(row => {
    const answer = byId.get(row.asset_id);
    if (!answer) return row;
    if (answer.verdict === 'resolved') {
      changed += 1;
      return {
        ...row,
        phase: 'staged',
        attempts: (row.attempts ?? 0) + 1,
        updated_at: new Date().toISOString(),
        blocked_reason: null,
        evidence_notes: [...(row.evidence_notes ?? []), {
          answer: answer.answer, url: answer.evidence_url ?? null,
          excerpt: answer.excerpt ?? null, locator: answer.locator ?? null,
          resolved_at: new Date().toISOString(), by: answer.by ?? 'human',
        }],
        next_action: 'generate-spec：按补证结论重出稿',
      };
    }
    const attempts = (row.attempts ?? 0) + 1;
    const exhausted = attempts >= budgets.sources;
    return {
      ...row,
      attempts,
      updated_at: new Date().toISOString(),
      phase: exhausted ? 'blocked' : 'evidence_gap',
      blocked_reason: exhausted ? 'budget_exhausted' : null,
      next_action: exhausted ? '按 coverage.replacement 同品类补位' : row.next_action,
    };
  });
  if (o['dry-run']) {
    console.log(`dry-run：将更新 ${answers.length} 条，其中 resolved ${answers.filter(item => item.verdict === 'resolved').length} 条`);
  } else {
    writeLedger(updated);
    console.log(`已回写 ${answers.length} 条结论（resolved ${changed}）`);
  }
  process.exit(0);
}

const candidates = ledger.filter(row => row.phase === 'evidence_gap' && (!o.id || row.asset_id === o.id));
if (!candidates.length) die(o.id ? `${o.id} 不在 evidence_gap 阶段` : '账本中没有 evidence_gap 的款');

const limit = Number(o.limit ?? candidates.length);
const evidenceDir = join(batchDir, 'evidence');
const cardsDir = join(batchDir, 'cards');
mkdirSync(evidenceDir, { recursive: true });
mkdirSync(cardsDir, { recursive: true });

const updated = [...ledger];
const generated = [];
const failed = [];

for (const row of candidates.slice(0, limit)) {
  const index = updated.findIndex(item => item.asset_id === row.asset_id);
  const url = row.candidate?.url;
  if (!url) {
    failed.push({ asset_id: row.asset_id, reason: '账本缺少 candidate.url，需先确定来源' });
    updated[index] = { ...row, blocked_reason: 'no_source', next_action: '确定原厂页面或手册 URL 后重跑 close-gaps' };
    continue;
  }
  const used = (row.evidence_notes ?? []).length;
  if (used >= budgets.sources) {
    failed.push({ asset_id: row.asset_id, reason: `已达来源预算 ${budgets.sources}` });
    updated[index] = { ...row, phase: 'blocked', blocked_reason: 'budget_exhausted', next_action: '按 coverage.replacement 同品类补位' };
    continue;
  }
  try {
    const page = await retrieve(url, evidenceDir);
    const { text, note } = textOf(page);
    const terms = keywordsOf(row);
    const excerpts = text ? passagesOf(text, terms) : [];
    const card = {
      schema_version: 1,
      batch: o.batch,
      asset_id: row.asset_id,
      category: row.category,
      qcode: row.qcode,
      generated_at: new Date().toISOString(),
      question: questionOf(row),
      identity: {
        source_url: page.url, final_url: page.final_url, kind: page.kind,
        sha256: page.sha256, fetched_at: page.fetched_at,
        stored: relative(batchDir, page.stored).replace(/\\/g, '/'),
        locator: row.candidate?.locator ?? null,
      },
      excerpts,
      extraction_note: note,
      rules,
      open_questions: row.gaps ?? [],
      budget: { sources_used: used, sources_max: budgets.sources, pages_max: budgets.pages },
      verdict: null,
      _answer_template: { asset_id: row.asset_id, verdict: 'resolved 或 unresolved', answer: '', evidence_url: page.url, excerpt: '', locator: '' },
    };
    const cardPath = join(cardsDir, row.asset_id + '.json');
    writeFileSync(cardPath, JSON.stringify(card, null, 2) + '\n');
    writeFileSync(join(cardsDir, row.asset_id + '.md'), renderCard(card));
    generated.push({ asset_id: row.asset_id, excerpts: excerpts.length, kind: page.kind, path: relative(root, cardPath) });
    updated[index] = { ...row, attempts: (row.attempts ?? 0) + 1, updated_at: new Date().toISOString() };
  } catch (error) {
    const attempts = (row.attempts ?? 0) + 1;
    failed.push({ asset_id: row.asset_id, reason: error.message });
    updated[index] = {
      ...row, attempts, updated_at: new Date().toISOString(),
      blocked_reason: 'source_unreachable',
      next_action: attempts >= budgets.sources ? '按 coverage.replacement 同品类补位' : '换来源重取证（当前来源不可达）',
      phase: attempts >= budgets.sources ? 'blocked' : 'evidence_gap',
    };
  }
}

if (o['dry-run']) {
  console.log(`dry-run：将生成 ${generated.length} 张卡，失败 ${failed.length}`);
} else {
  writeLedger(updated);
}

console.log(JSON.stringify({ batch: o.batch, generated, failed }, null, 2));

function renderCard(card) {
  const lines = [
    `# 判断卡 · ${card.asset_id}`,
    '',
    `- 品类：${card.category} · 交付 Q：${card.qcode}`,
    `- 来源：${card.identity.final_url}`,
    `- 存证：${card.identity.sha256.slice(0, 16)}（${card.identity.kind}，${card.identity.fetched_at}）`,
    '',
    `## 要回答什么`,
    '',
    card.question,
    '',
    '## 找到的原文',
    '',
  ];
  if (card.excerpts.length) {
    for (const excerpt of card.excerpts) lines.push(`- **${excerpt.term}**（${excerpt.matched}）：${excerpt.text}`, `  - ${excerpt.locator}`);
  } else {
    lines.push(card.extraction_note ?? '未在来源中找到与缺口关键词相关的段落，需人工阅读存证文件。');
  }
  lines.push('', '## 要守的规则', '');
  for (const rule of card.rules) lines.push(`- ${rule}`);
  lines.push('', '## 还没定的', '');
  for (const question of card.open_questions.length ? card.open_questions : ['（无结构化缺口，按上面问题判断）']) lines.push(`- ${question}`);
  lines.push('', '## 如何回写', '', '在 `verdict` 填 resolved/unresolved 并补 answer，然后：', '',
    '```', `node tools/evidence/close-gaps.mjs --batch ${card.batch} --answer <answers.json>`, '```', '');
  return lines.join('\n');
}
