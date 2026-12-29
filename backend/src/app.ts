// Kern des Creator-Backends. Nutzt nur Web-Standards und läuft darum unverändert auf Node und Cloudflare Workers.
import { ADMIN_CSS, ADMIN_HTML, ADMIN_JS } from './admin-page.ts';

export interface Database {
  all<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
  run(sql: string, ...params: (string | number | null)[]): Promise<number>;
}
export interface Context {
  db: Database;
  /** SHA-256 des Admin-Schlüssels als Hex. Der Schlüssel selbst liegt nirgends auf dem Server. */
  adminKeyHash: string;
  sessionSecret: string;
  ip: string;
  now?: number;
}
interface Row {
  code: string; name: string; bio: string; color: string; avatar_url: string; links: string;
  active: number; expires_at: number | null; created_at: number; supporters: number;
}

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS creators (code TEXT PRIMARY KEY, name TEXT NOT NULL, bio TEXT NOT NULL, color TEXT NOT NULL,
    avatar_url TEXT NOT NULL, links TEXT NOT NULL, active INTEGER NOT NULL, expires_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS supports (client_id TEXT PRIMARY KEY, code TEXT NOT NULL REFERENCES creators(code) ON DELETE CASCADE, created_at INTEGER NOT NULL, player TEXT)`,
  'CREATE INDEX IF NOT EXISTS supports_player ON supports(player)',
  'CREATE INDEX IF NOT EXISTS supports_code ON supports(code)',
  'CREATE TABLE IF NOT EXISTS rate (key TEXT PRIMARY KEY, count INTEGER NOT NULL, resets_at INTEGER NOT NULL)',
];

const SESSION_MS = 8 * 3600_000;
const COOKIE = 'nf_admin';
const SELECT = 'SELECT c.*, (SELECT COUNT(*) FROM supports s WHERE s.code = c.code) AS supporters FROM creators c';

class Problem extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const encoder = new TextEncoder();
const hex = (buffer: ArrayBuffer): string => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}
/** Vergleich ohne vorzeitigen Abbruch, damit die Laufzeit nichts über den Inhalt verrät. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const respond = (body: string | null, status: number, type: string, extra: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: { ...HEADERS, 'Content-Type': `${type}; charset=utf-8`, ...extra } });
const json = (value: unknown, status = 200, extra?: Record<string, string>): Response => respond(JSON.stringify(value), status, 'application/json', extra);

async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Problem(415, 'JSON erwartet.');
  const text = await request.text();
  if (text.length > 20_000) throw new Problem(413, 'Anfrage zu groß.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Problem(400, 'Ungültiges JSON.'); }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Problem(400, 'Ungültige Anfrage.');
  return value as Record<string, unknown>;
}

async function limit(ctx: Context, scope: string, max: number): Promise<void> {
  const now = ctx.now ?? Date.now();
  // Die IP-Adresse wird nur als kurzlebiger, gesalzener Hash gespeichert.
  const key = `${scope}:${(await hmac(ctx.sessionSecret, ctx.ip)).slice(0, 32)}`;
  await ctx.db.run('DELETE FROM rate WHERE resets_at <= ?', now);
  await ctx.db.run('INSERT INTO rate (key, count, resets_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1', key, now + 60_000);
  const [row] = await ctx.db.all<{ count: number }>('SELECT count FROM rate WHERE key = ?', key);
  if ((row?.count ?? 0) > max) throw new Problem(429, 'Zu viele Versuche. Warte eine Minute.');
}

const normalizeCode = (value: unknown): string => {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!/^[A-Z0-9_-]{3,20}$/.test(code)) throw new Problem(400, 'Ein Code hat 3 bis 20 Zeichen: A–Z, 0–9, - und _.');
  return code;
};
const clientId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw new Problem(400, 'Ungültige Client-ID.');
  return value.toLowerCase();
};
const playerId = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw new Problem(400, 'Ungültige Spieler-ID.');
  return value.toLowerCase();
};
const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.trim().slice(0, max) : '');
function httpsUrl(value: unknown, field: string): string {
  const raw = text(value, 500);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url.href;
  } catch { /* unten melden */ }
  throw new Problem(400, `${field}: Bitte eine vollständige https-Adresse angeben.`);
}

function parseCreator(body: Record<string, unknown>): Omit<Row, 'created_at' | 'supporters'> {
  const name = text(body['name'], 40);
  if (!name) throw new Problem(400, 'Der Name fehlt.');
  const color = text(body['color'], 7) || '#f2a93b';
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Problem(400, 'Ungültige Farbe.');
  const links = (Array.isArray(body['links']) ? body['links'] : []).slice(0, 6).map((l: unknown) => {
    const link = (typeof l === 'object' && l !== null ? l : {}) as Record<string, unknown>;
    return { label: text(link['label'], 30), url: httpsUrl(link['url'], 'Link') };
  }).filter((l) => l.label && l.url);
  const expires = body['expiresAt'];
  if (expires !== null && expires !== undefined && !(typeof expires === 'number' && Number.isSafeInteger(expires))) throw new Problem(400, 'Ungültiges Ablaufdatum.');
  return {
    code: normalizeCode(body['code']), name, bio: text(body['bio'], 400), color, avatar_url: httpsUrl(body['avatarUrl'], 'Bild'),
    links: JSON.stringify(links), active: body['active'] === false ? 0 : 1, expires_at: typeof expires === 'number' ? expires : null,
  };
}
const toPublic = (r: Row): object => ({
  code: r.code, name: r.name, bio: r.bio, color: r.color, avatarUrl: r.avatar_url, links: JSON.parse(r.links) as unknown, supporters: r.supporters,
});
const toAdmin = (r: Row): object => ({ ...toPublic(r), active: !!r.active, expiresAt: r.expires_at, createdAt: r.created_at });

async function isAdmin(request: Request, ctx: Context): Promise<boolean> {
  const token = request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [expires, nonce, signature] = token?.split('.') ?? [];
  if (!expires || !nonce || !signature || Number(expires) < (ctx.now ?? Date.now())) return false;
  return same(signature, await hmac(ctx.sessionSecret, `${expires}.${nonce}`));
}

async function route(request: Request, ctx: Context): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const key = `${request.method} ${path}`;
  const now = ctx.now ?? Date.now();
  const cookie = (value: string, age: number): string => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}`;

  if (key === 'GET /') return json({ name: 'Nachtfalk Creator-API', status: 'ok' });
  if (key === 'GET /admin') return respond(ADMIN_HTML, 200, 'text/html');
  if (key === 'GET /admin/app.js') return respond(ADMIN_JS, 200, 'text/javascript');
  if (key === 'GET /admin/style.css') return respond(ADMIN_CSS, 200, 'text/css');

  if (key === 'GET /api/creators') {
    const rows = await ctx.db.all<Row>(`${SELECT} WHERE c.active = 1 AND (c.expires_at IS NULL OR c.expires_at > ?) ORDER BY supporters DESC, c.name LIMIT 200`, now);
    return json(rows.map(toPublic), 200, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=30' });
  }
  if (key === 'POST /api/codes/redeem') {
    await limit(ctx, 'redeem', 20);
    const body = await readBody(request);
    const client = clientId(body['clientId']);
    const code = normalizeCode(body['code']);
    const find = async (): Promise<Row | undefined> => (await ctx.db.all<Row>(`${SELECT} WHERE c.code = ?`, code))[0];
    const row = await find();
    if (!row || !row.active) return json({ valid: false, reason: 'Diesen Code gibt es nicht.' });
    if (row.expires_at !== null && row.expires_at <= now) return json({ valid: false, reason: 'Dieser Code ist abgelaufen.' });
    await ctx.db.run('INSERT INTO supports (client_id, code, created_at) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET code = excluded.code, created_at = excluded.created_at', client, code, now);
    return json({ valid: true, creator: toPublic((await find())!) });
  }
  if (key === 'POST /api/codes/release') {
    await limit(ctx, 'redeem', 20);
    await ctx.db.run('DELETE FROM supports WHERE client_id = ?', clientId((await readBody(request))['clientId']));
    return json({ ok: true });
  }

  // Meldet den eigenen Spieler und fragt, welche anderen einen Code nutzen. Spieler-IDs sind in Minecraft ohnehin öffentlich.
  if (key === 'POST /api/badges') {
    await limit(ctx, 'badges', 60);
    const body = await readBody(request);
    await ctx.db.run('UPDATE supports SET player = ? WHERE client_id = ?', playerId(body['self']), clientId(body['clientId']));
    const players = [...new Set((Array.isArray(body['players']) ? body['players'] : []).slice(0, 100).map(playerId))];
    const rows = !players.length ? [] : await ctx.db.all<{ player: string; code: string }>(
      `SELECT s.player, s.code FROM supports s JOIN creators c ON c.code = s.code WHERE s.player IN (${players.map(() => '?').join(', ')})
        AND c.active = 1 AND (c.expires_at IS NULL OR c.expires_at > ${Number(now)}) ORDER BY s.created_at`, ...players);
    return json({ badges: Object.fromEntries(rows.map((r) => [r.player, r.code])) });
  }

  if (path.startsWith('/api/admin/')) {
    const origin = request.headers.get('origin');
    if (request.method !== 'GET' && origin && new URL(origin).host !== url.host) throw new Problem(403, 'Fremde Herkunft abgelehnt.');
    if (key === 'POST /api/admin/login') {
      await limit(ctx, 'login', 5);
      const given = (await readBody(request))['key'];
      if (typeof given !== 'string' || !same(await sha256(given.trim()), ctx.adminKeyHash)) throw new Problem(401, 'Der Admin-Schlüssel stimmt nicht.');
      const payload = `${now + SESSION_MS}.${crypto.randomUUID()}`;
      return json({ ok: true }, 200, { 'Set-Cookie': cookie(`${payload}.${await hmac(ctx.sessionSecret, payload)}`, SESSION_MS / 1000) });
    }
    if (!(await isAdmin(request, ctx))) throw new Problem(401, 'Bitte melde dich an.');
    if (key === 'POST /api/admin/logout') return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
    if (key === 'GET /api/admin/creators') return json((await ctx.db.all<Row>(`${SELECT} ORDER BY c.name`)).map(toAdmin));
    if (key === 'POST /api/admin/creators') {
      const c = parseCreator(await readBody(request));
      const added = await ctx.db.run('INSERT INTO creators (code, name, bio, color, avatar_url, links, active, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(code) DO NOTHING',
        c.code, c.name, c.bio, c.color, c.avatar_url, c.links, c.active, c.expires_at, now);
      if (!added) throw new Problem(409, 'Diesen Code gibt es schon.');
      return json({ ok: true }, 201);
    }
    const match = /^\/api\/admin\/creators\/([^/]+)$/.exec(path);
    if (match) {
      const code = normalizeCode(decodeURIComponent(match[1]!));
      if (request.method === 'PUT') {
        // Der Code selbst bleibt fest, weil Unterstützer an ihm hängen.
        const c = parseCreator({ ...(await readBody(request)), code });
        const changed = await ctx.db.run('UPDATE creators SET name = ?, bio = ?, color = ?, avatar_url = ?, links = ?, active = ?, expires_at = ? WHERE code = ?',
          c.name, c.bio, c.color, c.avatar_url, c.links, c.active, c.expires_at, code);
        if (!changed) throw new Problem(404, 'Diesen Code gibt es nicht.');
        return json({ ok: true });
      }
      if (request.method === 'DELETE') {
        await ctx.db.run('DELETE FROM supports WHERE code = ?', code);
        if (!(await ctx.db.run('DELETE FROM creators WHERE code = ?', code))) throw new Problem(404, 'Diesen Code gibt es nicht.');
        return json({ ok: true });
      }
    }
  }
  throw new Problem(404, 'Nicht gefunden.');
}

export async function handle(request: Request, ctx: Context): Promise<Response> {
  try {
    return await route(request, ctx);
  } catch (error) {
    if (error instanceof Problem) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Interner Fehler.' }, 500);
  }
}
