import path from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = path.resolve(fileURLToPath(new URL('../public', import.meta.url)));
const port = Number(process.env.PORT) || 3000;

const server = Bun.serve({
  hostname: '127.0.0.1',
  port,
  async fetch(req) {
    const url = new URL(req.url);
    const reqPath = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const resolved = path.resolve(publicDir, `.${reqPath}`);

    // Prevent directory traversal outside ./public.
    if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }

    const file = Bun.file(resolved);
    if (!(await file.exists())) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(file);
  }
});

console.log(`Listening on http://127.0.0.1:${server.port}`);
