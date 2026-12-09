import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** While developing: the page may hand a picture of itself to be kept in art/review/shots (see `hoops.keep` in main.ts). */
const shots = (): Plugin => ({
  name: 'shots',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      const name = (new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? 'shot').replace(/[^a-z0-9_-]/gi, '');
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => {
        const dir = resolve(import.meta.dirname, 'art/review/shots');
        mkdirSync(dir, { recursive: true });
        writeFileSync(resolve(dir, `${name}.jpg`), Buffer.concat(parts));
        res.end('ok');
      });
    });
  },
});

export default defineConfig({
  base: './',
  plugins: [shots()],
  server: { host: '127.0.0.1', port: 5230, strictPort: true },
  preview: { host: '127.0.0.1', port: 4230, strictPort: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
