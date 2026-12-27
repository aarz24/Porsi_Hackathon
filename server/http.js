import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const maxBody = 64 * 1024;
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.svg', 'image/svg+xml'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.woff2', 'font/woff2'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

// Use the same public inventory as the offline installer. Request paths
// are only ever map keys, and never used to open files on disk.
function staticAssets() {
  const docs = new URL('../docs/', import.meta.url);
  const worker = readFileSync(new URL('sw.js', docs), 'utf8');
  const inventory = worker.match(/^const ASSETS = (.+);$/m);
  if (!inventory) throw new Error('Missing public asset list. Run npm run build.');
  const assets = new Map();
  for (const name of [...JSON.parse(inventory[1]), 'sw.js']) {
    const type = mime.get(extname(name));
    if (!type || !/^(?:[\w-]+\/)*[\w-]+\.\w+$/.test(name)) throw new Error('Invalid public asset');
    let bytes = readFileSync(new URL(name, docs));
    if (name === 'index.html') {
      bytes = Buffer.from(bytes.toString('utf8').replace('<head>',
        '<head>\n  <meta name="porsi-storage" content="sqlite">'));
    }
    assets.set('/' + name, { type, bytes });
  }
  return assets;
}

export function publicEndpoint(origin) {
  if (!origin) return null;
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || ['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {
    throw new Error('PORSI_PUBLIC_ORIGIN must be an HTTPS origin with no path or trailing slash.');
  }
  return url;
}

function requestContext(req, res, endpoint) {
  const port = req.socket.localPort;
  const suffix = port === 80 ? '' : ':' + port;
  const host = req.headers.host?.toLowerCase();
  if (req.headersDistinct.host?.length !== 1) return null;
  const secure = !!endpoint && host === endpoint.host;
  if (secure) {
    if (req.headers['x-forwarded-proto'] !== 'https') return null;
  } else if ((host !== '127.0.0.1' + suffix && host !== 'localhost' + suffix)
      || req.headers.forwarded || req.headers['x-forwarded-for'] || req.headers['x-forwarded-proto']) return null;
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  // A link may navigate to the app shell. API and asset requests from
  // another origin still fail the checks below.
  const landing = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' &&
    req.headers['sec-fetch-dest'] === 'document' && ['/', '/index.html'].includes(req.url.split('?', 1)[0]);
  const expected = secure ? endpoint.origin : 'http://' + host;
  if (!landing && ((origin !== undefined && origin !== expected) ||
      (site !== undefined && site !== 'none' && site !== 'same-origin'))) return null;
  if (req.method === 'POST' && (secure || req.url.startsWith('/api/auth/')) && origin !== expected) return null;
  const key = secure ? '__Host-porsi' : 'porsi_' + port;
  const cookie = req.headers.cookie?.split(';').map(c=>c.trim()).find(c=>c.startsWith(key+'='));
  return {
    secure,
    token: cookie?.slice(key.length + 1),
    setToken(token) {
      res.setHeader('Set-Cookie', key + '=' + (token ?? '') +
        (secure ? '; Secure; Path=/' : '; Path=/api') +
        '; HttpOnly; SameSite=Strict; Max-Age=' + (token ? 604800 : 0));
    },
  };
}

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

async function readJson(req) {
  if (!/^application\/json\s*(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
    throw error(415, 'Expected application/json.');
  }
  if (Number(req.headers['content-length']) > maxBody) throw error(413, 'Request too large.');
  const chunks = [];
  let size = 0;
  // Preserve the socket on oversized chunked requests to send a 413 response.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) throw error(413, 'Request too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw error(400, 'Invalid JSON.');
  }
}

function json(res, status, value) {
  const text = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
}

export function createHttpServer(handle, endpoint = null) {
  const assets = staticAssets();
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
      "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
    try {
      const context = requestContext(req, res, endpoint);
      if (!context) throw error(403, 'Request origin unavailable.');
      const path = req.url.split('?', 1)[0];
      const api = path.startsWith('/api/') || path === '/api';
      const allowed = api ? ['GET', 'POST'] : ['GET', 'HEAD'];
      if (!allowed.includes(req.method)) {
        res.setHeader('Allow', allowed.join(', '));
        throw error(405, 'Method not allowed.');
      }
      if (api) {
        const body = req.method === 'POST' ? await readJson(req) : undefined;
        json(res, 200, await handle(req.method, path, body, context));
        return;
      }
      const asset = assets.get(path === '/' ? '/index.html' : path);
      if (!asset) throw error(404, 'File not found.');
      res.writeHead(200, { 'Content-Type': asset.type, 'Content-Length': asset.bytes.length });
      res.end(req.method === 'HEAD' ? undefined : asset.bytes);
    } catch (failure) {
      req.resume();
      const status = failure?.status;
      if (Number.isInteger(status) && status >= 400 && status < 500) {
        json(res, status, { error: failure.message });
      } else {
        json(res, 500, { error: 'Unable to process the request.' });
      }
    }
  });
}
