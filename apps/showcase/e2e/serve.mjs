// Serves the static export in out/ the way a static host does, for the browser tests.
// A folder answers with its index.html with or without the trailing slash; anything
// missing gets 404.html with status 404. Only GET and HEAD are accepted.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, isAbsolute, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../out/', import.meta.url));
const port = Number(process.env.SHOWCASE_E2E_PORT ?? 4319);
if (!existsSync(join(root, 'index.html'))) {
  console.error('out/ has no index.html. Run `npm run build --workspace @ax-harness/showcase` first.');
  process.exit(1);
}

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.png': 'image/png',
};

function resolve(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const target = normalize(join(root, decoded));
  // Never serve anything outside out/, however the path is spelled.
  const inside = relative(root, target);
  if (inside.startsWith('..') || isAbsolute(inside)) return null;
  for (const candidate of [target, join(target, 'index.html'), `${target}.html`]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end();
    return;
  }
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  const file = resolve(pathname);
  const status = file ? 200 : 404;
  const body = file ?? join(root, '404.html');
  response.writeHead(status, { 'content-type': types[extname(body)] ?? 'application/octet-stream' });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  // A browser that navigates away mid-download aborts the response; that must not stop
  // the server for the rest of the run.
  const stream = createReadStream(body);
  stream.on('error', () => response.destroy());
  response.on('close', () => stream.destroy());
  stream.pipe(response);
}).on('clientError', (_error, socket) => socket.destroy())
  .listen(port, '127.0.0.1', () => console.log(`showcase on http://127.0.0.1:${port}`));
