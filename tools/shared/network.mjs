import * as http from 'node:http';
import { connect } from 'node:net';

const PROXY_VARS = ['HTTPS_PROXY', 'HTTP_PROXY', 'NODE_USE_ENV_PROXY'];

export function configureNetwork(proxyUrl) {
  if (!proxyUrl) return { configured: false, origin: null, globalProxy: false };
  const proxy = new URL(proxyUrl);
  if (!(proxy.protocol === 'http:' && proxy.hostname === '127.0.0.1' && proxy.port &&
    !proxy.username && !proxy.password && proxy.pathname === '/')) {
    throw new Error('仅支持本机 http 代理地址（http://127.0.0.1:<port>）');
  }
  process.env.HTTPS_PROXY = proxy.origin;
  process.env.HTTP_PROXY = proxy.origin;
  process.env.NODE_USE_ENV_PROXY = '1';
  const globalProxy = typeof http.setGlobalProxyFromEnv === 'function';
  if (globalProxy) http.setGlobalProxyFromEnv();
  return { configured: true, origin: proxy.origin, globalProxy };
}

export function clearNetwork() {
  for (const name of PROXY_VARS) delete process.env[name];
  if (typeof http.setGlobalProxyFromEnv === 'function') http.setGlobalProxyFromEnv();
}

export function probeProxyPort(proxyUrl, timeoutMs = 1500) {
  const { hostname, port } = new URL(proxyUrl);
  return new Promise(resolve => {
    const socket = connect({ host: hostname, port: Number(port) });
    const done = ok => { socket.destroy(); resolve(ok); };
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
    socket.setTimeout(timeoutMs, () => done(false));
  });
}

export async function probe(url = 'https://www.wikidata.org/', timeoutMs = 10000) {
  const started = Date.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
    await response.body?.cancel();
    return { ok: response.ok || (response.status >= 300 && response.status < 400), status: response.status, ms: Date.now() - started };
  } catch (error) {
    return { ok: false, status: null, ms: Date.now() - started, error: error.message };
  }
}

export async function applyWithFallback(proxyUrl, { label = '网络', required = false } = {}) {
  if (!proxyUrl) return { mode: 'direct', reason: '未配置代理' };
  const settings = configureNetwork(proxyUrl);
  if (await probeProxyPort(proxyUrl)) return { mode: 'proxy', ...settings };
  clearNetwork();
  const message = `${label}：代理 ${proxyUrl} 不可达，已回退直连`;
  if (required) throw new Error(message + '（要求强制代理）');
  console.warn(message);
  return { mode: 'direct', reason: 'proxy_unreachable', attempted: proxyUrl };
}
