// Einstieg für Cloudflare Workers mit D1-Datenbank (der kostenlose Tarif reicht).
import { handle, SCHEMA, type Database } from './app.ts';

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
interface D1 { prepare(sql: string): D1Statement; batch(statements: D1Statement[]): Promise<unknown> }
interface Env { DB: D1; ADMIN_KEY_HASH: string; SESSION_SECRET: string }

let ready: Promise<unknown> | undefined;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.ADMIN_KEY_HASH || !env.SESSION_SECRET) return new Response('Backend ist nicht eingerichtet.', { status: 503 });
    ready ??= env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql))).catch((error: unknown) => { ready = undefined; throw error; });
    await ready;
    const db: Database = {
      all: async <T>(sql: string, ...params: (string | number | null)[]) => (await env.DB.prepare(sql).bind(...params).all<T>()).results,
      run: async (sql, ...params) => (await env.DB.prepare(sql).bind(...params).run()).meta.changes,
    };
    return handle(request, { db, adminKeyHash: env.ADMIN_KEY_HASH, sessionSecret: env.SESSION_SECRET, ip: request.headers.get('cf-connecting-ip') ?? 'unbekannt' });
  },
};
