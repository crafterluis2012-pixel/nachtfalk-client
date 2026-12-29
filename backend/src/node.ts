// Startet das Backend mit Node und SQLite (für lokale Nutzung oder einen eigenen Server).
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { handle, SCHEMA, type Database } from './app.ts';

export function openDatabase(file: string): Database {
  const db = new DatabaseSync(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  for (const sql of SCHEMA) db.exec(sql);
  return {
    all: async <T>(sql: string, ...params: (string | number | null)[]) => db.prepare(sql).all(...params) as T[],
    run: async (sql, ...params) => Number(db.prepare(sql).run(...params).changes),
  };
}

export interface ServeOptions { port: number; host: string; db: Database; adminKeyHash: string; sessionSecret: string; trustProxy: boolean }

export function serve(options: ServeOptions): Promise<Server> {
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > 64_000) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      // Hinter einem eigenen Reverse-Proxy steht die echte Adresse als letzter Eintrag in X-Forwarded-For.
      const forwarded = options.trustProxy ? req.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim() : undefined;
      const proto = options.trustProxy && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      const hasBody = chunks.length > 0 && req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(new URL(req.url ?? '/', `${proto}://${req.headers.host ?? 'localhost'}`), {
        method: req.method, headers, body: hasBody ? Buffer.concat(chunks).toString('utf8') : undefined,
      });
      const response = await handle(request, { ...options, ip: forwarded ?? req.socket.remoteAddress ?? 'unbekannt' });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  return new Promise((resolve, reject) => { server.once('error', reject).listen(options.port, options.host, () => resolve(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const env = join(root, '.env');
  if (existsSync(env)) process.loadEnvFile(env);
  const { ADMIN_KEY_HASH, SESSION_SECRET } = process.env;
  if (!ADMIN_KEY_HASH || !SESSION_SECRET) {
    console.error('Bitte zuerst einrichten:  npm run setup -w backend');
    process.exit(1);
  }
  const port = Number(process.env['PORT'] ?? 8787), host = process.env['HOST'] ?? '127.0.0.1';
  await serve({
    port, host, db: openDatabase(process.env['DATABASE'] ?? join(root, 'creators.sqlite')),
    adminKeyHash: ADMIN_KEY_HASH, sessionSecret: SESSION_SECRET, trustProxy: process.env['TRUST_PROXY'] === '1',
  });
  console.log(`Creator-Backend läuft. Verwaltung: http://${host}:${port}/admin`);
}
