/** Serves `dist` the way GitHub Pages does: `/name` finds `name.html`, and anything unknown is a 404. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

const port = Number(process.env.PORT ?? 4173);
const base = (process.env.BASE_PATH || '/').replace(/\/*$/, '/');
const dist = process.env.DIST ?? 'dist';
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url!, 'http://localhost').pathname);
  const inside = path.startsWith(base) ? normalize('/' + path.slice(base.length)) : undefined;
  const tries = inside === undefined ? [] : inside.endsWith('/') ? [inside + 'index.html'] : [inside, inside + '.html'];
  for (const file of tries) {
    const body = await readFile(join(dist, file)).catch(() => undefined);
    if (!body) continue;
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
    return;
  }
  response.writeHead(404, { 'content-type': types['.html']! }).end(await readFile(join(dist, '404.html')).catch(() => 'Not found'));
});
// Port 0 means any free one, so say which it was.
server.listen(port, () => console.log(`http://localhost:${(server.address() as AddressInfo).port}${base}`));
