// Serves the valley folder for the viewer: node valley/lab/serve.mjs, then open http://localhost:4180/view/
import http from 'node:http';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The exported years live outside the source tree; /data/ reads them from there.
const data = path.resolve(root, '..', process.env.VALLEY_DATA || 'work/valley-data');
const port = Number(process.env.PORT || 4180);
// Stills of the picture the page sends while it is being worked on (PUT /still/<name>.jpg) land here.
const stills = path.resolve(root, '..', 'work', 'valley-stills');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname === '/') { response.writeHead(302, { location: '/view/' }).end(); return; }
    if (request.method === 'PUT' && pathname.startsWith('/still/')) {
      const name = pathname.slice(7);
      if (!/^[\w.-]+\.(jpg|png)$/.test(name)) { response.writeHead(400).end(); return; }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      await mkdir(stills, { recursive: true });
      await writeFile(path.join(stills, name), Buffer.concat(chunks));
      response.writeHead(204).end();
      return;
    }
    const from = pathname.startsWith('/data/') ? data : root;
    let filename = path.resolve(from, '.' + (from === data ? pathname.slice(5) : pathname));
    if (!filename.startsWith(from + path.sep)) { response.writeHead(403).end(); return; }
    if ((await stat(filename)).isDirectory()) filename = path.join(filename, 'index.html');
    const bytes = await readFile(filename);
    // The same policy as the site, so nothing here leans on inline script or style.
    response.writeHead(200, {
      'content-type': types[path.extname(filename)] || 'application/octet-stream', 'cache-control': 'no-store',
      'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; worker-src 'self'",
    });
    response.end(bytes);
  } catch { response.writeHead(404, { 'content-type': 'text/plain' }).end('not found'); }
}).listen(port, () => console.log(`valley viewer on http://localhost:${port}/view/`));
