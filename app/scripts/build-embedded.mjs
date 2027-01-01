// Packs public/ into the Worker, for deploying from places that cannot use the static asset upload.
// Writes .embedded/ (ignored by git). Deploy with: npm run deploy:embedded
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, '.embedded');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};
rmSync(out, { recursive: true, force: true });
mkdirSync(out);

// Same _headers file as the static asset deploy: a path line, then indented header lines.
const rules = [];
for (const line of readFileSync(join(root, 'public/_headers'), 'utf8').split('\n')) {
  if (/^\S/.test(line)) rules.push([line.trim(), []]);
  else if (line.trim()) rules.at(-1)[1].push(line.trim().split(/:\s*(.*)/s).slice(0, 2));
}

const imports = [];
const entries = [];
for (const file of readdirSync(join(root, 'public'), { recursive: true }).sort()) {
  const type = TYPES[extname(file)];
  if (!type) continue;
  const raw = readFileSync(join(root, 'public', file));
  const zip = !/png|woff2/.test(type);
  const path = file === 'index.html' ? '/' : `/${file}`;
  const headers = { 'Content-Type': type, 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: `W/"${createHash('sha256').update(raw).digest('hex').slice(0, 20)}"` };
  if (zip) headers['Content-Encoding'] = 'gzip';
  for (const [at, list] of rules) if (at === '/*' || at === path) Object.assign(headers, Object.fromEntries(list));
  const n = imports.length;
  writeFileSync(join(out, `f${n}.bin`), zip ? gzipSync(raw, { level: 9 }) : raw);
  imports.push(`import f${n} from './f${n}.bin';`);
  entries.push(`[${JSON.stringify(path)}, [f${n}, ${JSON.stringify(headers)}]]`);
}

writeFileSync(join(out, 'index.js'), `${imports.join('\n')}
import app from '../src/worker.js';
const files = new Map([${entries.join(',\n')}]);
export default {
  fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/api/')) return app.fetch(req, env, ctx);
    const hit = files.get(pathname);
    if (!hit) return new Response('Not found', { status: 404 });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const [body, headers] = hit;
    if (req.headers.get('If-None-Match') === headers.ETag) {
      const { 'Content-Encoding': _, ...rest } = headers;
      return new Response(null, { status: 304, headers: rest });
    }
    return new Response(req.method === 'HEAD' ? null : body, { headers, encodeBody: headers['Content-Encoding'] ? 'manual' : 'automatic' });
  },
};
`);
console.log(`${entries.length} files packed`);
