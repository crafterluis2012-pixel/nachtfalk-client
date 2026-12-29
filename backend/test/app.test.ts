import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { handle, sha256, type Context } from '../src/app.ts';
import { openDatabase, serve } from '../src/node.ts';

const KEY = 'test-schluessel';
let server: Server, base = '', cookie = '';
const client = randomUUID();
const post = (path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST'): Promise<Response> =>
  fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = async (res: Response): Promise<any> => res.json();

before(async () => {
  server = await serve({ port: 0, host: '127.0.0.1', db: openDatabase(':memory:'), adminKeyHash: await sha256(KEY), sessionSecret: 'geheim', trustProxy: false });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); });

test('Admin-Bereich ist ohne Anmeldung gesperrt', async () => {
  assert.equal((await fetch(`${base}/api/admin/creators`)).status, 401);
  assert.equal((await post('/api/admin/creators', { code: 'ABC', name: 'x' })).status, 401);
  assert.equal((await post('/api/admin/login', { key: 'falsch' })).status, 401);
  const forged = `nf_admin=${Date.now() + 9e6}.abc.${'0'.repeat(64)}`;
  assert.equal((await fetch(`${base}/api/admin/creators`, { headers: { cookie: forged } })).status, 401);
});

test('Anmelden, Creator anlegen, Fehleingaben ablehnen', async () => {
  const login = await post('/api/admin/login', { key: KEY });
  assert.equal(login.status, 200);
  const set = login.headers.get('set-cookie')!;
  assert.match(set, /HttpOnly; SameSite=Strict/);
  cookie = set.split(';')[0]!;
  const creator = { code: 'falke', name: 'Falke', bio: 'Hallo', color: '#4aa8d8', links: [{ label: 'Web', url: 'https://example.com' }] };
  assert.equal((await post('/api/admin/creators', creator, { cookie })).status, 201);
  assert.equal((await post('/api/admin/creators', creator, { cookie })).status, 409);
  assert.equal((await post('/api/admin/creators', { ...creator, code: 'X1Y', avatarUrl: 'javascript:alert(1)' }, { cookie })).status, 400);
  assert.equal((await post('/api/admin/creators', { ...creator, code: 'X2Y' }, { cookie, origin: 'https://boese.example' })).status, 403);
});

test('Code einlösen zählt jeden Client nur einmal', async () => {
  const first = await data(await post('/api/codes/redeem', { code: ' Falke ', clientId: client }));
  assert.equal(first.valid, true);
  assert.equal(first.creator.supporters, 1);
  assert.equal((await data(await post('/api/codes/redeem', { code: 'FALKE', clientId: client }))).creator.supporters, 1);
  assert.equal((await data(await post('/api/codes/redeem', { code: 'FALKE', clientId: randomUUID() }))).creator.supporters, 2);
  assert.deepEqual(await data(await post('/api/codes/redeem', { code: 'NIX', clientId: client })), { valid: false, reason: 'Diesen Code gibt es nicht.' });
  await post('/api/codes/release', { clientId: client });
  assert.equal((await data(await fetch(`${base}/api/creators`)))[0].supporters, 1);
});

test('Symbole: nur Spieler mit gültigem Code werden genannt', async () => {
  const [me, other, stranger, friend] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  await post('/api/codes/redeem', { code: 'FALKE', clientId: friend });
  assert.deepEqual(await data(await post('/api/badges', { clientId: friend, self: other, players: [] })), { badges: {} });
  assert.deepEqual(await data(await post('/api/badges', { clientId: randomUUID(), self: me, players: [other, stranger] })), { badges: { [other]: 'FALKE' } });
  assert.equal((await post('/api/badges', { clientId: friend, self: 'x', players: [] })).status, 400);
  await post('/api/codes/release', { clientId: friend });
  assert.deepEqual(await data(await post('/api/badges', { clientId: randomUUID(), self: me, players: [other] })), { badges: {} });
});

test('Deaktivierte und abgelaufene Codes sind ungültig und nicht öffentlich', async () => {
  const update = (extra: object): Promise<Response> => post('/api/admin/creators/FALKE', { name: 'Falke', ...extra }, { cookie }, 'PUT');
  assert.equal((await update({ active: false })).status, 200);
  assert.equal((await data(await post('/api/codes/redeem', { code: 'FALKE', clientId: client }))).valid, false);
  assert.equal((await update({ expiresAt: Date.now() - 1000 })).status, 200);
  assert.equal((await data(await post('/api/codes/redeem', { code: 'FALKE', clientId: client }))).reason, 'Dieser Code ist abgelaufen.');
  assert.deepEqual(await data(await fetch(`${base}/api/creators`)), []);
});

test('Löschen entfernt Creator und Zuordnungen', async () => {
  assert.equal((await post('/api/admin/creators/FALKE', {}, { cookie }, 'DELETE')).status, 200);
  assert.equal((await post('/api/admin/creators/FALKE', {}, { cookie }, 'DELETE')).status, 404);
});

test('Zu viele Anmeldeversuche werden gebremst, nach einer Minute geht es weiter', async () => {
  const ctx: Context = { db: openDatabase(':memory:'), adminKeyHash: await sha256(KEY), sessionSecret: 's', ip: '1.2.3.4' };
  const attempt = (now: number): Promise<Response> => handle(new Request('http://x/api/admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"key":"nein"}',
  }), { ...ctx, now });
  for (let i = 0; i < 5; i++) assert.equal((await attempt(1_000_000)).status, 401);
  assert.equal((await attempt(1_000_000)).status, 429);
  assert.equal((await attempt(1_061_000)).status, 401);
});

test('Admin-Seite kommt mit strenger Sicherheitsrichtlinie', async () => {
  const res = await fetch(`${base}/admin`);
  assert.match(res.headers.get('content-security-policy')!, /default-src 'none'/);
  assert.match(await res.text(), /Creator-Verwaltung/);
});
