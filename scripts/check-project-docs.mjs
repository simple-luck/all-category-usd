import {existsSync, readFileSync} from 'node:fs';
import {dirname, extname, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadPolicyManifest} from '../asset_catalog/src/audit-contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const active = [
  'AGENTS.md', 'README.md', 'docs/INDEX.md', 'docs/STATUS.md', 'docs/KNOWLEDGE_GOVERNANCE.md',
  'docs/bulk-asset-spec-requirements(1).md', 'asset_catalog/README.md',
  'asset_catalog/docs/DECISIONS.md', 'asset_catalog/docs/POLICY_STATUS_MATRIX.md',
  'asset_catalog/docs/PIPELINE_INTERFACE_CONTRACT.md', 'asset_catalog/docs/GIT_COLLABORATION_GUIDE.md',
  'asset_catalog/docs/PARALLEL_DEVELOPMENT_PLAN.md', 'asset_catalog/docs/WORKFLOW.md'
];

const withoutCode = text => text.replace(/^\s*([`~]{3,})[^\n]*\n[\s\S]*?^\s*\1[ \t]*$/gm, '');
const slug = title => title.toLowerCase().trim().replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/ /g, '-');
const headings = new Map();
function anchors(path) {
  if (!headings.has(path)) {
    const counts = new Map();
    const ids = new Set();
    for (const [, title] of withoutCode(readFileSync(path, 'utf8')).matchAll(/^#{1,6} +(.+?)\s*#*\s*$/gm)) {
      const base = slug(title);
      const count = counts.get(base) ?? 0;
      counts.set(base, count + 1);
      ids.add(count ? base + '-' + count : base);
    }
    headings.set(path, ids);
  }
  return headings.get(path);
}

const errors = [];
for (const document of active) {
  const source = resolve(root, document);
  if (!existsSync(source)) {
    errors.push(document + ' 缺少活动文档');
    continue;
  }
  const prose = withoutCode(readFileSync(source, 'utf8')).replace(/`[^`\n]+`/g, '');
  for (const [, anglePath, barePath] of prose.matchAll(/\]\(\s*(?:<([^>]+)>|((?:[^\s()]|\([^()]*\))+))\s*\)/g)) {
    const link = anglePath ?? barePath;
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link)) continue;
    const [path, anchor] = link.split('#', 2);
    try {
      const target = path ? resolve(dirname(source), decodeURIComponent(path)) : source;
      const local = relative(root, target);
      if (local.startsWith('..') || !existsSync(target)) throw new Error('本地路径缺失或越界');
      if (anchor && extname(target).toLowerCase() === '.md' && !anchors(target).has(decodeURIComponent(anchor))) {
        throw new Error('标题锚点缺失');
      }
    } catch (error) {
      errors.push(document + ' → ' + link + ' · ' + error.message);
    }
  }
}

try {
  loadPolicyManifest();
} catch (error) {
  errors.push('评估运行时政策 · ' + error.message);
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('活动文档 ' + active.length + ' 份，本地链接及运行时政策校验通过');
}
