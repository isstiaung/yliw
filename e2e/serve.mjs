/**
 * Serves the site the way production does: the static export in out/ with
 * clean URLs (/calendar -> calendar.html, like Cloudflare's static assets),
 * index.html for /, 404.html for anything else, and the Worker's own code for
 * live wallpapers under /w/, with its database held in memory.
 */
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('../out/', import.meta.url).pathname;
const PORT = Number(process.env.PORT ?? 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml',
};

async function resolve(pathname) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const candidates = safe.endsWith('/') ? [join(safe, 'index.html')] : [safe, `${safe}.html`, join(safe, 'index.html')];
  for (const candidate of candidates) {
    const file = join(ROOT, candidate);
    if (!file.startsWith(ROOT)) continue;
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {}
  }
  return null;
}

// The Worker is TypeScript. Bundled here, in memory, it is the same code
// Wrangler uploads, answering the same requests.
const bundle = await build({
  stdin: {
    contents: "export { handle } from './worker/wallpaper'; export { localDatabase, schemaIn } from './worker/standIns';",
    resolveDir: new URL('..', import.meta.url).pathname,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'warning',
});
const worker = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`);
const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) }, DB: worker.localDatabase(worker.schemaIn(new URL('../migrations', import.meta.url).pathname)) };

async function wallpaper(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
    method: req.method,
    headers: Object.entries(req.headers).filter(([, value]) => typeof value === 'string'),
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
  const response = await worker.handle(request, env, { waitUntil: promise => void promise.catch(() => {}) });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/w' || pathname.startsWith('/w/')) return wallpaper(req, res);
  const file = await resolve(pathname);
  const target = file ?? join(ROOT, '404.html');
  res.writeHead(file ? 200 : 404, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' });
  res.end(await readFile(target));
}).listen(PORT, () => console.log(`serving out/ on http://127.0.0.1:${PORT}`));
