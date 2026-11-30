import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { DatabaseSync } from 'node:sqlite';
import { check, get, open, rows, rule } from '../shared/legacy.mjs';
import { applyWithFallback } from '../shared/network.mjs';
import { current } from '../shared/policy.mjs';
import { addSpec, review } from '../shared/review.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: {
  registry: { type: 'string' }, 'replay-cache': { type: 'string' }, 'stop-after': { type: 'string' },
  open: { type: 'boolean' }, 'require-proxy': { type: 'boolean' },
}});
if (!positionals.length && process.stdin.isTTY) {
  const input = createInterface({ input:process.stdin, output:process.stdout });
  try { positionals.push(await input.question('目录 ID 或名称（例如 C498）：')); }
  finally { input.close(); }
}
check(positionals.length === 1 && (!opts['stop-after'] || opts['stop-after'] === 'discovery'),
  '请提供一个目录 ID 或准确名称。');
const hash = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const lockPath = path => existsSync(path) ? realpathSync(path).toLowerCase() : resolve(path).toLowerCase();
function write(path, value) {
  const temp = path + '.' + process.pid + '.tmp';
  writeFileSync(temp, typeof value === 'string' ? value : json(value));
  renameSync(temp, path);
}
const registry = read(opts.registry ?? join(here, '../../data/backups/production-profiles.json'));
const repoBase = join(here, '..', '..');
const fromBase = path => resolve(repoBase, path);
const sourcePath = realpathSync(fromBase(registry.source_db));
const sourceSnapshot = () => hash(json([hash(readFileSync(sourcePath)),
  existsSync(sourcePath+'-wal') ? hash(readFileSync(sourcePath+'-wal')) : null]));
const baseline = sourceSnapshot();
const categories = open(sourcePath, { readOnly: true });
let category;
try {
  const name = positionals[0].trim();
  const hits = rows(categories, 'SELECT id,name,kind,status FROM category_nodes WHERE id=? OR name=? ORDER BY id',
    name.toUpperCase(), name);
  check(hits.length === 1, '需要唯一目录 ID；查到 '+hits.length+' 个节点');
  [category] = hits;
  check(category.kind === 'object_type' && category.status === 'approved', '目录需要已批准的物品类型 '+category.id);
} finally { categories.close(); }

const profile = registry.categories?.[category.id];
check(profile, '目录 '+category.id+' 缺少官方发现来源配置，请先登记该类的公开资料入口');
const config = read(fromBase(profile.discovery));
check(config.category === category.id, '目录与发现配置不匹配');
const adapter = read(fromBase(profile.research));
const recipes = profile.evidence ? read(fromBase(profile.evidence)) : [];
check(Array.isArray(recipes) && Array.isArray(adapter.jobs), '本地资料配置不完整');
if (registry.network_proxy) {
  await applyWithFallback(registry.network_proxy, { required: Boolean(opts['require-proxy']) });
}
const versions = ['category-e2e.mjs','../discovery/category-batch.mjs','../evidence/research-identity.mjs','../generation/generate-spec.mjs',
  '../shared/review.mjs','../shared/delivery.mjs','../shared/policy.mjs','../shared/spec-modeling.mjs','../templates/spec_template.md'];
const git = spawnSync('git', ['rev-parse','HEAD'], { cwd: here, encoding: 'utf8' }).stdout?.trim() ?? null;
const manifest = { source: sourcePath, baseline, category: category.id, policy: rule, git,
  code_sha256: hash(versions.map(file => hash(readFileSync(join(here,file)))).join('\n')),
  input_sha256: hash(json({ config, adapter, recipes })) };
const run = category.id.toLowerCase()+'-'+hash(json(manifest)).slice(0, 16);
const root = join(resolve(registry.output), run);
mkdirSync(root, { recursive: true });
const discovery = join(root, 'discovery');
const production = join(root, 'specs');
const research = join(root, 'research');
const snapshots = [join(discovery,'catalog.sqlite'),join(production,'catalog.sqlite')];
check(snapshots.every(path => lockPath(path) !== lockPath(sourcePath)), '禁止写入授权源库');
const lock = new DatabaseSync(join(root,'lock.sqlite'));
lock.exec('PRAGMA busy_timeout=1000; BEGIN EXCLUSIVE');

function execute(script, args) {
  const child = spawnSync(process.execPath, [join(here,script), ...args], {
    encoding: 'utf8', maxBuffer: 8*1024*1024,
  });
  check(child.status === 0, `子进程 ${script} 退出码 ${child.status}\n${(child.stderr || child.stdout || child.error?.message || '').slice(-1500)}`);
  return JSON.parse(child.stdout.replace(/^(?:\(node:\d+\).*\n|\(Use \`node --trace-warnings.*\n)+/gm, '').trim());
}
const discoverArgs = ['--source-db',sourcePath,'--config',profile.discovery];
try {
  const finishedPath = join(root,'result.json');
  const finished = existsSync(finishedPath) ? read(finishedPath) : null;
  if (finished && !opts['stop-after']) {
    check(finished.run === run && finished.database.sha256 === hash(readFileSync(join(root,finished.database.file))) &&
      finished.preview_sha256 === hash(readFileSync(join(root,'publish-preview.json'))),
    '已完成批次的 SQLite 或预演发生变化，请核查该运行目录');
    console.log(json({ ...finished, replayed:true, output:root }));
    if (opts.open && process.platform === 'win32') spawnSync('explorer.exe',[join(root,'index.html')],{windowsHide:true});
  } else {
    write(join(root,'manifest.json'), {...manifest, run});
    execute('../discovery/category-batch.mjs', [...discoverArgs,'--run-dir',discovery,
      ...(opts['replay-cache'] ? ['--replay-cache',resolve(opts['replay-cache'])] : [])]);
    const found = read(join(discovery,'reconciliation.json'));
    if (opts['stop-after']) {
      console.log(json({ run, found: found.counts.discovered, output: root, next: 'research' }));
      process.exitCode = 0;
    } else {
      const cache = url => {
        const body = join(discovery,'cache',hash(url)+'.html');
        if (!existsSync(body)) return null;
        const bytes = readFileSync(body);
        const metadata = read(join(discovery,'cache',hash(url)+'.json'));
        check(metadata.url === url && metadata.sha256 === hash(bytes), '已获取资料摘要不匹配');
        const html = bytes.toString('utf8');
        const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
        return { url, sha256: metadata.sha256, text: main.replace(/<(script|style|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
          .replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').toLowerCase() };
      };
      const stable = new Map(recipes.map(recipe => [recipe.url,recipe]));
      check(stable.size === recipes.length, '同一型号存在多条资料版本');
      const sourceProof = new Map();
      const verdicts = found.rows.map(item => {
        const recipe = stable.get(item.url);
        if (!recipe) return {
          url: item.url, model: item.page_title ?? item.slug, outcome: 'pending',
          reason: '发现新型号，缺少有来源的主要结构和交互声明，继续走补证。',
          sources: [{ id:'offer', url:item.url, locator:'官方商品页标题', claim:'条目出现在原厂目录。' }],
        };
        const { anchors, approval, ...verdict } = recipe;
        const proof = verdict.sources.map(source => cache(source.url));
        const primary = cache(item.url);
        const guard = primary && Array.isArray(anchors) && anchors.length &&
          anchors.every(text => primary.text.includes(text.toLowerCase()));
        if (!guard || verdict.outcome === 'new' && !proof.every(Boolean)) {
          return { ...verdict, outcome:'pending', reason:'官网版本未找到原结构锚点，需补查最新页面。' };
        }
        sourceProof.set(item.url, proof.filter(Boolean).map(({ url, sha256 }) => ({ url, sha256 })));
        return verdict;
      });
      const available = new Set(verdicts.filter(item => item.outcome === 'new').map(item => item.id));
      const historical = new Set(read(join(discovery,'history.json')).map(item => item.id));
      for (const item of verdicts.filter(item => item.outcome === 'same')) {
        if (!available.has(item.same_as) && !historical.has(item.same_as)) {
          item.outcome = 'pending';
          item.reason = '同系列主款尚未通过本轮资料核对。';
        }
      }
      // Supplemental research is scoped to unresolved items with positive receipts.
      const reviewPath = join(root,'review-input.json');
      write(reviewPath, verdicts);
      execute('../discovery/category-batch.mjs', [...discoverArgs,'--run-dir',production,
        '--replay-cache',discovery,'--review',reviewPath]);
      let produced = read(join(production,'reconciliation.json'));
      let working = production;
      const pending = new Set(produced.rows.filter(row => row.status === 'pending').map(row => row.url));
      let supplemental;
      let reviewTasks = [];
      if (pending.size) {
        const setup = join(root,'research-config.json');
        write(setup, { ...adapter, parent:production, output:research, source_db:sourcePath,
          parent_review:reviewPath, batch_config:profile.discovery, jobs:adapter.jobs.filter(job => pending.has(job.url)) });
        supplemental = execute('../evidence/research-identity.mjs', ['--setup',setup,'--state',join(root,'research-pointer.json')]);
        const evidenceRun = read(join(research,'recheck.json'));
        const history = read(join(discovery,'history.json'));
        reviewTasks = evidenceRun.rows.filter(item => !item.proposed_same_as).map(item => {
          const configured = adapter.jobs.find(job => job.url === item.url);
          const targetIds = configured?.targets ?? [...new Set(history.map(row => row.id))].slice(0,20);
          const product = found.rows.find(row => row.url === item.url);
          const task = {
            item: item.url, model:item.model, category:category.id, policy:rule, q:produced.qcode,
            prior_gap:item.reason, catalog:product.catalogs, discovery_snapshot:product.snapshot,
            comparison:history.filter(row => targetIds.includes(row.id)).slice(0,30),
            evidence:item.attempts.map(page => ({ url:page.url, sha256:page.sha256, side:page.side, status:page.status,
              limitation:page.extraction ?? page.error, facts:(page.excerpts ?? []).map((fact,index) => ({
                id:page.number+'.'+(index+1), ...fact,
              })),
            })),
          };
          return { task_id:category.id+'-'+hash(item.url).slice(0,16), sha256:hash(json(task)), ...task };
        });
        write(join(root,'agent-review-queue.json'),reviewTasks);

        if (evidenceRun.child) {
          working = join(research,'follow-up');
          produced = read(join(working,'reconciliation.json'));
        }
        const ledger = new DatabaseSync(join(working,'batch.sqlite'));
        try {
          ledger.exec('CREATE TABLE IF NOT EXISTS supplemental_receipts (url TEXT PRIMARY KEY, receipt TEXT NOT NULL)');
          const put = ledger.prepare('INSERT INTO supplemental_receipts(url,receipt) VALUES(?,?) ON CONFLICT(url) DO UPDATE SET receipt=excluded.receipt WHERE receipt<>excluded.receipt');
          for (const item of evidenceRun.rows) put.run(item.url,json(item));
          ledger.exec('CREATE TABLE IF NOT EXISTS agent_review_queue (task_id TEXT PRIMARY KEY, sha256 TEXT NOT NULL, payload TEXT NOT NULL)');
          const offer = ledger.prepare('INSERT INTO agent_review_queue VALUES (?,?,?) ON CONFLICT(task_id) DO UPDATE SET sha256=excluded.sha256,payload=excluded.payload WHERE sha256<>excluded.sha256');
          for (const task of reviewTasks) offer.run(task.task_id,task.sha256,json(task));

        } finally { ledger.close(); }
      }
      const databasePath = join(working,'catalog.sqlite');
      const docs = [];
      const db = open(databasePath);
      try {
        for (const item of produced.rows.filter(row => row.spec)) {
          const verdict = verdicts.find(row => row.url === item.url);
          const qa = read(join(working,item.spec.qa)).records[0];
          const bytes = readFileSync(join(working,item.spec.file));
          check(item.asset_id === qa.asset_id && item.spec.sha256 === hash(bytes), '草稿身份或正文摘要不一致');
          const proof = sourceProof.get(item.url);
          const folder = working === production ? 'specs/' : 'research/follow-up/';
          const receipt = { asset_id:item.asset_id, sha256:item.spec.sha256, sources:proof, spec:folder+item.spec.page };
          const approval = stable.get(item.url)?.approval;
          const checks = ['asset_boundary','brand_free','physics','source_claims'];
          const blockers = [...qa.draft.errors,...qa.gate.draft_blockers,...(item.spec.gaps ?? []),
            ...(qa.duplicate_signals ?? []).map(signal => JSON.stringify(signal))];
          if (approval?.sha256 !== receipt.sha256 || !approval.reviewer ||
            !checks.every(key => approval.checks?.[key] === true)) {
            blockers.push('需要与本稿 SHA-256 绑定的四项语义审核');
          }
          if (blockers.length || !proof?.length) {
            docs.push({ ...receipt, status:'needs_evidence_or_review', blockers });
            continue;
          }
          const reason = '隔离验收。原厂实物、款式差异与历史对照已复核，当前来源缓存摘要绑定本次运行。';
          const reviewer = 'sandbox-production-e2e';
          const [candidateReview] = review(db,reviewer,[{ subject:'asset',id:item.asset_id,decision:'approved',reason,
            verified_urls:verdict.sources.map(source => source.url),
            evidence_binding:proof, scope:'isolated_acceptance', semantic_reviewer:approval.reviewer }]);
          const version = addSpec(db,item.asset_id,bytes);
          const spec = current(db,item.asset_id);
          check(spec.version === version && spec.sha256 === item.spec.sha256, '当前版本已变化');
          const [specReview] = review(db,reviewer,[{ subject:'spec',id:item.asset_id,decision:'approved',reason,
            version,sha256:spec.sha256,checks:approval.checks,
            evidence_binding:proof, scope:'isolated_acceptance', semantic_reviewer:approval.reviewer }]);
          docs.push({ ...receipt, version, candidate_review_id:candidateReview, spec_review_id:specReview,
            status:'accepted_in_isolation' });
        }
      } finally { db.close(); }
      const reports = join(root,'validation');
      const validation = execute('../catalog.mjs',['validate','--strict','--db',databasePath,'--out',reports,
        '--reviews',join(here,'../../data/reviews')]);
      const preview = execute('../catalog.mjs',['publish','--dry-run','--db',databasePath,'--report',join(root,'publish-preview.json')]);
      check(baseline === sourceSnapshot(), '授权源库在运行期间发生变化');
      const summary = { run, category:category.id, scope:'isolated_acceptance', offers:produced.counts,
        database:{ file:working === production ? 'specs/catalog.sqlite' : 'research/follow-up/catalog.sqlite',
          sha256:hash(readFileSync(databasePath)) }, preview_sha256:hash(readFileSync(join(root,'publish-preview.json'))),
        review_queue:reviewTasks.length,
        research:supplemental && { pages:supplemental.pages_retrieved, pending:supplemental.pending,
          vertex_requests:supplemental.vertex_requests_reserved }, docs, validation, eligible:preview.manifest_rows };

      const escaped = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
      const links = docs.map(doc => '<li><a href="'+escaped(doc.spec)+'">'+escaped(doc.asset_id)+'</a> · '+escaped(doc.status)+
        (doc.version ? ' · v'+doc.version+' · 审核 '+doc.candidate_review_id+' / '+doc.spec_review_id : '')+'</li>').join('');
      write(join(root,'index.html'), '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>目录生产批次</title>'+
        '<style>body{max-width:860px;margin:3rem auto;padding:0 1rem;font:16px/1.7 system-ui;color:#203835}nav a{display:block}</style>'+
        '<h1>'+escaped(category.name)+' · '+escaped(category.id)+'</h1><p>隔离验收 · '+escaped(run)+'</p><p>'+
        produced.counts.discovered+' 个条目 · '+(produced.counts.pending ?? 0)+' 条待补证 · '+preview.manifest_rows+
        ' 条发布预演</p><ul>'+links+'</ul><nav><a href="specs/reconciliation.md">逐项对账</a>'+
        (supplemental ? '<a href="research/index.html">补证与复审</a><a href="agent-review-queue.json">Agent 待审材料</a>' : '')+
        '<a href="result.json">SQLite 与审核回执</a><a href="publish-preview.json">发布预演</a></nav>');
      write(join(root,'result.json'),summary);
      write(join(resolve(registry.output),'latest-'+category.id+'.json'),{run,output:root});
      console.log(json({ ...summary, output:root }));
      if (opts.open && process.platform === 'win32') spawnSync('explorer.exe',[join(root,'index.html')],{windowsHide:true});
    }
  }
} finally { lock.close(); }
