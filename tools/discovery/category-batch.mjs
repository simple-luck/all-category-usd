import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { backup, DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { check, get, open, rule } from '../shared/legacy.mjs';
import { deliveryQ, validSlug } from '../shared/policy.mjs';
import { stage } from '../shared/review.mjs';

const { values: options } = parseArgs({ options: {
  'source-db': { type: 'string' }, 'run-dir': { type: 'string' }, config: { type: 'string' },
  review: { type: 'string' }, 'max-items': { type: 'string' }, 'replay-cache': { type: 'string' },
}});
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';
const read = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const nonempty = value => typeof value === 'string' && value.trim();
const max = Number(options['max-items'] ?? Number.MAX_SAFE_INTEGER);
check(options['source-db'] && options['run-dir'] && options.config && Number.isSafeInteger(max) && max > 0,
  '用法：--source-db <只读源库> --run-dir <独立批次目录> --config <目录种子.json> [--review <意见.json>] [--max-items <条数>] [--replay-cache <已存证的批次目录>]');
const source = realpathSync(options['source-db']);
const root = resolve(options['run-dir']);
mkdirSync(root, { recursive: true });
const cache = join(root, 'cache');
const dbPath = join(root, 'catalog.sqlite');
const ledger = join(root, 'batch.sqlite');
const lockPath = join(root, 'batch-lock.sqlite');
const canonicalPath = path => existsSync(path) ? realpathSync(path).toLowerCase() : path.toLowerCase();
check([dbPath, ledger, lockPath].every(path => canonicalPath(source) !== canonicalPath(path)),
  '运行目录中的库必须与源库隔离');
const config = read(options.config);
check(Array.isArray(config.catalogs) && config.catalogs.length && /^[CT][0-9]+$/.test(config.category), '无效的目录种子');
const codeHash = digest(['./category-batch.mjs', '../generation/generate-spec.mjs', '../review/draft-review.mjs',
  '../templates/spec_template.md', '../shared/spec-modeling.mjs', '../shared/review.mjs',
  '../shared/policy.mjs', '../shared/legacy.mjs'].map(path => digest(readFileSync(new URL(path, import.meta.url)))).join('\n'));
const git = spawnSync('git', ['rev-parse', 'HEAD'], {
  cwd: fileURLToPath(new URL('.', import.meta.url)), encoding: 'utf8',
}).stdout?.trim() || null;
const sourceFiles = () => ({ source_sha256: digest(readFileSync(source)),
  source_wal_sha256: existsSync(source+'-wal') ? digest(readFileSync(source+'-wal')) : null });
const binding = { source, ...sourceFiles(), config_sha256: digest(readFileSync(options.config)),
  code_sha256: codeHash, policy: rule, git };
const runId = config.category.toLowerCase() + '_' + digest(json(binding)).slice(0, 16);
const seeds = config.catalogs.map(seed => {
  const url = new URL(seed.url);
  check(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    Array.isArray(seed.products ?? []) && (seed.products ?? []).every(product =>
      /^[a-z0-9-]+$/.test(product.slug) && ['base', 'variants'].includes(product.mode)), '目录种子或产品选择无效');
  const keywords = seed.keywords ?? [];
  check(Array.isArray(keywords) && keywords.every(word => typeof word === 'string' && /^[a-z0-9-]+$/.test(word)) &&
    ((seed.products ?? []).length || keywords.length) &&
    (!keywords.length || Number.isSafeInteger(seed.keyword_limit) && seed.keyword_limit > 0 && seed.keyword_limit <= 100),
  '关键词目录需要可用关键词及 1 到 100 条上限');
  return { ...seed, url, products: seed.products ?? [], keywords };
});
const reviews = options.review ? read(options.review) : [];
check(Array.isArray(reviews), '审核输入必须为数组');
const byUrl = new Map(reviews.map(review => [review.url, review]));
check(byUrl.size === reviews.length, '同一发现条目有多条审核');
const supported = new Set(['new', 'same', 'excluded', 'pending']);
for (const verdict of reviews) {
  check(supported.has(verdict.outcome) && nonempty(verdict.model) && nonempty(verdict.reason) &&
    Array.isArray(verdict.sources) && verdict.sources.length && verdict.sources.every(item =>
      /^https:\/\//.test(item.url) && nonempty(item.id) && nonempty(item.locator) && nonempty(item.claim)),
  '审核须注明型号、裁决、原因和可定位事实 ' + verdict.url);
}
const proposed = reviews.filter(review => review.outcome === 'new');
check(new Set(proposed.map(review => review.id)).size === proposed.length &&
  proposed.every(review => validSlug(review.id) && nonempty(review.identity) && review.spec),
  '新款应有唯一稳定 ID、身份和结构化 Spec');

function atomic(path, data) {
  const temporary = path + '.' + process.pid + '.tmp';
  writeFileSync(temporary, data);
  renameSync(temporary, path);
}

async function capture(url, hosts) {
  const key = digest(url);
  const metadata = join(cache, key + '.json');
  const body = join(cache, key + '.html');
  function cached(directory) {
    const info = read(join(directory, key + '.json'));
    const bytes = readFileSync(join(directory, key + '.html'));
    check(info.url === url && info.sha256 === digest(bytes), '网页缓存摘要不符 ' + url);
    return { ...info, html: bytes.toString('utf8') };
  }
  if (existsSync(metadata)) return cached(cache);
  if (options['replay-cache']) {
    const replay = join(resolve(options['replay-cache']), 'cache');
    const local = cached(replay);
    const info = { url: local.url, fetched_url: local.fetched_url, retrieved_at: local.retrieved_at, sha256: local.sha256 };
    atomic(body, readFileSync(join(replay, key + '.html')));
    atomic(metadata, json(info));
    return cached(cache);
  }
  let target = new URL(url);
  for (let redirects = 0; redirects < 5; redirects++) {
    check(target.protocol === 'https:' && !target.username && !target.password && !target.port &&
      hosts.has(target.hostname), '超出目录授权域 ' + target.href);
    const response = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(25000) });
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      await response.body?.cancel();
      target = new URL(response.headers.get('location'), target);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('HTTP ' + response.status + ' ' + target.href);
    }
    const parts = [];
    let size = 0;
    for await (const part of response.body) {
      size += part.length;
      check(size <= 8 * 1024 * 1024, '官网页面超过采集上限');
      parts.push(part);
    }
    const bytes = Buffer.concat(parts);
    const info = { url, fetched_url: target.href, retrieved_at: new Date().toISOString(), sha256: digest(bytes) };
    atomic(body, bytes);
    atomic(metadata, json(info));
    return cached(cache);
  }
  throw Error('重定向次数过多 ' + url);
}

function discover(seed, html) {
  const found = new Map();
  for (const match of html.matchAll(/<a\b[^>]*\shref\s*=\s*["']([^"']+)["']/gi)) {
    let href;
    try { href = new URL(match[1].replaceAll('&amp;', '&'), seed.url); } catch { continue; }
    const slug = href.pathname.match(/(?:^|\/)products\/([a-z0-9-]+)\/?$/)?.[1];
    if (!slug || href.hostname !== seed.url.hostname || href.protocol !== 'https:') continue;
    const variant = href.searchParams.get('variant');
    const product = new URL('/products/' + slug, seed.url);
    if (!found.has(slug)) found.set(slug, { base: product.href, variants: new Set() });
    if (/^[0-9]+$/.test(variant ?? '')) {
      product.searchParams.set('variant', variant);
      found.get(slug).variants.add(product.href);
    }
  }
  const listed = new Set(seed.products.map(product => product.slug));
  const extras = [...found.keys()].filter(slug => !listed.has(slug) &&
    seed.keywords.some(keyword => slug.includes(keyword))).sort().slice(0, seed.keyword_limit ?? 0);
  return [...seed.products, ...extras.map(slug => ({ slug, mode: 'base' }))].flatMap(({ slug, mode }) => {
    const product = found.get(slug);
    if (!product) return [];
    return (mode === 'variants' && product.variants.size ? [...product.variants].sort() : [product.base])
      .map(url => ({ url, slug, catalog: seed.url.href }));
  });
}

const lock = new DatabaseSync(lockPath);
lock.exec('PRAGMA busy_timeout=1000; BEGIN EXCLUSIVE');
const database = new DatabaseSync(ledger);
let catalog;
try {
  database.exec('PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS items (url TEXT PRIMARY KEY, result TEXT NOT NULL);');
  // The separate lock covers the run, while ledger receipts commit individually.
  const saved = database.prepare("SELECT value FROM metadata WHERE key='binding'").get();
  check(saved ? saved.value === json(binding) : !existsSync(dbPath), '目录绑定不同，或已有来源不明的隔离库');
  if (!saved) database.prepare("INSERT INTO metadata VALUES('binding',?)").run(json(binding));
  if (!existsSync(dbPath)) {
    const input = open(source, { readOnly: true });
    const temporary = join(mkdtempSync(join(root, 'snapshot-')), 'catalog.sqlite');
    try { await backup(input, temporary); } finally { input.close(); }
    renameSync(temporary, dbPath);
  }
  catalog = open(dbPath);
  const category = get(catalog, 'SELECT * FROM category_nodes WHERE id=?', config.category);
  const q = deliveryQ(catalog, { id: null, primary_category_id: config.category });
  check(category?.status === 'approved' && category.kind === 'object_type' && q, '批次只接受已批准类型和交付 Q');
  mkdirSync(cache, { recursive: true });
  const fetchErrors = [];
  const queue = new Map();
  const hosts = new Set(seeds.flatMap(seed => [seed.url.hostname, ...(seed.redirect_hosts ?? [])]));
  for (const seed of seeds) {
    let snapshot;
    try { snapshot = await capture(seed.url.href, hosts); }
    catch (error) { fetchErrors.push({ catalog: seed.url.href, error: error.message }); continue; }
    const discovered = discover(seed, snapshot.html);
    if (!discovered.length) fetchErrors.push({ catalog: seed.url.href, error: '目录未找到符合筛选条件的商品链接' });
    for (const item of discovered) {
      const previous = queue.get(item.url);
      if (previous) previous.catalogs.push(item.catalog);
      else queue.set(item.url, { url: item.url, slug: item.slug, catalogs: [item.catalog] });
    }
  }
  const previous = database.prepare('SELECT result FROM items WHERE url=?');
  const save = database.prepare('INSERT OR REPLACE INTO items VALUES(?,?)');
  const history = catalog.prepare('SELECT a.id,a.title,a.identity,a.differentiator,a.features,e.url,e.model FROM assets a LEFT JOIN evidence e ON e.asset_id=a.id WHERE COALESCE(a.primary_category_id,a.legacy_leaf_id)=? AND (a.batch IS NULL OR a.batch<>?) ORDER BY a.id,e.id').all(config.category, runId);
  atomic(join(root, 'history.json'), json(history));
  const completed = new Map();
  let attempted = 0;
  for (const item of queue.values()) {
    const verdict = byUrl.get(item.url);
    const reviewHash = verdict ? digest(json(verdict)) : null;
    const old = previous.get(item.url);
    const receipt = old && JSON.parse(old.result);
    if (receipt && receipt.status !== 'error' && receipt.status !== 'awaiting_review') {
      check(receipt.review_sha256 === reviewHash, '已完成条目的复审必须开新运行目录 ' + item.url);
      completed.set(item.url, receipt);
      continue;
    }
    if (attempted >= max || receipt?.status === 'awaiting_review' && !verdict) continue;
    attempted++;
    const result = { ...item, review_sha256: reviewHash, model: verdict?.model,
      reason: verdict?.reason, sources: verdict?.sources };
    try {
      const { html, ...snapshot } = await capture(item.url, hosts);
      result.snapshot = snapshot;
      result.page_title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim().replace(/\s+/g, ' ');
      result.status = verdict?.outcome ?? 'awaiting_review';
      if (verdict?.outcome === 'same') {
        check(history.some(a => a.id === verdict.same_as) || proposed.some(a => a.id === verdict.same_as && queue.has(a.url)),
          '同款指向必须是本类别既有对象或本批主款');
        result.asset_id = verdict.same_as;
      }
      if (verdict?.outcome === 'new') {
        const directDuplicate = history.find(a => a.identity === verdict.identity ||
          a.url === item.url || a.url && a.url.split('?')[0] === item.url.split('?')[0]);
        check(!directDuplicate, '命中历史同身份或同产品页 ' + directDuplicate?.id);
        const collision = get(catalog, 'SELECT id FROM assets WHERE batch=? AND identity=? AND id<>?', runId, verdict.identity, verdict.id);
        check(!collision, '命中本批同身份 ' + collision?.id);
        const evidence = verdict.sources.map(({ url, locator }) => ({ url, model: verdict.model, locator }));
        for (const specSource of verdict.spec.sources) {
          check(verdict.sources.some(s => s.id === specSource.id && s.url === specSource.url && s.locator === specSource.locator),
            'Spec 来源须匹配本条审核回执');
        }
        stage(catalog, runId, [{
          id: verdict.id, category: config.category, title: verdict.spec.title, traits: verdict.traits,
          identity: verdict.identity, differentiator: verdict.reason, features: verdict.features, evidence,
        }]);
        result.asset_id = verdict.id;
        const destination = join(root, verdict.id);
        const temporary = mkdtempSync(join(root, 'draft-'));
        const specInput = join(temporary, 'input.json');
        atomic(specInput, json([{ ...verdict.spec, asset_id: verdict.id }]));
        if (!existsSync(destination)) {
          const generated = join(temporary, 'output');
          const execution = spawnSync(process.execPath, [fileURLToPath(new URL('./spec-pilot-page.mjs', import.meta.url)),
            '--db', dbPath, '--input', specInput, '--out', generated, ...(verdict.draft ? ['--draft'] : [])], { encoding: 'utf8' });
          check(execution.status === 0, execution.stderr || execution.stdout || '生成器执行失败');
          check(!read(join(generated, 'qa.json')).records[0].draft.errors.length, 'B-1 草稿核查失败');
          renameSync(generated, destination);
        }
        const [proof] = read(join(destination, 'evidence.json'));
        const bytes = readFileSync(join(destination, verdict.id + '.md'));
        check(proof.asset_id === verdict.id && proof.sha256 === digest(bytes), '续跑草稿摘要不符');
        result.spec = { file: verdict.id + '/' + verdict.id + '.md', page: verdict.id + '/index.html',
          qa: verdict.id + '/qa.json', sha256: proof.sha256, gaps: proof.modeling_gaps };
      }
    } catch (error) {
      result.status = 'error';
      result.error = error.message;
    }
    save.run(item.url, json(result));
    completed.set(item.url, result);
  }
  const rows = [...queue.values()].map(item => completed.get(item.url) ??
    JSON.parse(previous.get(item.url)?.result ?? 'null') ?? { ...item, status: 'queued' });
  const report = { run: runId, binding, category: config.category, qcode: q.qcode, fetch_errors: fetchErrors,
    unused_review_urls: reviews.filter(review => !queue.has(review.url)).map(review => review.url),
    counts: { discovered: rows.length, staged: get(catalog, 'SELECT COUNT(*) AS n FROM assets WHERE batch=?', runId).n,
      specs: rows.filter(row => row.spec).length, ...Object.fromEntries(
        [...Map.groupBy(rows, row => row.status)].map(([status, items]) => [status, items.length])) }, rows };
  const sourceAfter = sourceFiles();
  check(binding.source_sha256 === sourceAfter.source_sha256 && binding.source_wal_sha256 === sourceAfter.source_wal_sha256,
    '期间源库发生变化，请重新核查源快照');
  atomic(join(root, 'reconciliation.json'), json(report));
  const cell = value => String(value ?? '').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim();
  const lines = rows.map(row => [row.model ?? row.slug, '[商品]('+row.url+') · ' +
    row.catalogs.map(url => '[目录]('+url+')').join(' '), row.status,
    row.asset_id, row.error ?? row.reason,
    row.sources?.map(s => '['+s.locator+']('+s.url+') '+s.claim).join('；'),
    row.spec && '[查看]('+row.spec.page+')'].map(cell).join(' | '));
  atomic(join(root, 'reconciliation.md'), '# ' + config.category + ' 批次对账\n\n' + runId +
    ' · '+q.qcode+'\n\n' + Object.entries(report.counts).map(([name, count]) => name+' '+count).join(' · ') +
    '\n\n| 型号 | 发现来源 | 结果 | 主对象 | 原因 | 证据 | Spec |\n| --- | --- | --- | --- | --- | --- | --- |\n' +
    lines.map(line => '| '+line+' |').join('\n')+'\n');
  console.log(json({ run: runId, attempted, ...report.counts, fetch_errors: fetchErrors, output: root }));
  if (fetchErrors.length || rows.some(row => row.status === 'error')) process.exitCode = 1;
} finally {
  catalog?.close();
  database.close();
  lock.close();
}
