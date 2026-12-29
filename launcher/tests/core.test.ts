import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ownsJavaEdition } from '../src/main/accounts';
import { resolveInput } from '../src/main/address';
import { Bridge } from '../src/main/bridge';
import { cleanSettings, newProfile, ProfileStore } from '../src/main/config';
import { addLocalFiles, listContent, removeContent, toggleContent } from '../src/main/content';
import { Creators } from '../src/main/creators';
import { applyOptions } from '../src/main/game';
import { downloadAll, HttpError } from '../src/main/net';
import { authorize } from '../src/main/oauth';
import { Sounds } from '../src/main/sounds';
import { explain, toTrack } from '../src/main/spotify';
import { instanceDir, safeName, setDataRoot } from '../src/main/store';
import { buildArguments, mavenPath, mergeVersions, rulesAllow, splitArgs, type Installation, type VersionJson } from '../src/main/versions';
import { toAccelerator } from '../src/renderer/ui/controls';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'nachtfalk-'));
  setDataRoot(dir);
  return () => rmSync(dir, { recursive: true, force: true });
});

describe('Adressleiste', () => {
  it.each([
    ['google.com', 'https://google.com/'], ['https://a.de/x?y=1', 'https://a.de/x?y=1'], ['localhost:3000/a', 'http://localhost:3000/a'],
    ['müller.de', 'https://xn--mller-kva.de/'], ['minecraft rezepte', 'https://www.google.com/search?q=minecraft%20rezepte'],
    ['was ist 1.5?', 'https://www.google.com/search?q=was%20ist%201.5%3F'], ['javascript:alert(1)', 'https://www.google.com/search?q=javascript%3Aalert(1)'],
  ])('%s', (input, expected) => expect(resolveInput(input, 'google')).toBe(expected));
});

describe('Versionen', () => {
  it('wertet Regeln aus', () => {
    expect(rulesAllow(undefined)).toBe(true);
    expect(rulesAllow([{ action: 'allow', features: { is_demo_user: true } }])).toBe(false);
    expect(rulesAllow([{ action: 'allow' }, { action: 'disallow', os: { name: 'gibtsnicht' } }])).toBe(true);
  });
  it('bildet Maven-Pfade', () => {
    expect(mavenPath('net.fabricmc:fabric-loader:0.20.1')).toBe('net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar');
    expect(mavenPath('a.b:c:1:natives-windows')).toBe('a/b/c/1/c-1-natives-windows.jar');
  });
  it('lässt Bibliotheken des Loaders gewinnen', () => {
    const base = { id: '1', type: 'release', mainClass: 'A', libraries: [{ name: 'org.ow2.asm:asm:9.6' }, { name: 'x:y:1' }], arguments: { game: ['a'], jvm: ['b'] } } satisfies VersionJson;
    const merged = mergeVersions({ id: 'f', type: 'release', mainClass: 'B', libraries: [{ name: 'org.ow2.asm:asm:9.9' }], arguments: { game: ['c'] } }, base);
    expect(merged.libraries.map((l) => l.name)).toEqual(['org.ow2.asm:asm:9.9', 'x:y:1']);
    expect(merged.mainClass).toBe('B');
    expect(merged.arguments).toEqual({ game: ['a', 'c'], jvm: ['b'] });
  });
  it('baut Startargumente für neue und alte Versionen', () => {
    const profile = { ...newProfile('p', '1', 'vanilla'), memoryMb: 2048, jvmArgs: '-Da="b c" -Dx=1', gc: 'zgc' as const };
    const id = { uuid: 'u', name: 'Steve', accessToken: 'GEHEIM', clientId: 'c' };
    const inst = (version: Partial<VersionJson>): Installation => ({
      version: { id: '1', type: 'release', mainClass: 'Main', libraries: [], ...version }, mcVersion: '1', java: 'java', classpath: ['a.jar', 'b.jar'], nativesDir: 'n', assetsDir: 'as', gameAssets: 'as',
    });
    const modern = buildArguments(inst({ javaVersion: { component: 'x', majorVersion: 25 }, arguments: { game: ['--username', '${auth_player_name}', { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' }], jvm: ['-cp', '${classpath}'] } }), profile, 'g', id);
    expect(modern).toContain('-Xmx2048M');
    expect(modern).toContain('-XX:+UseZGC');
    expect(modern).toContain('-Da=b c');
    expect(modern).not.toContain('--demo');
    expect(modern.slice(-3)).toEqual(['Main', '--username', 'Steve']);
    const legacy = buildArguments(inst({ minecraftArguments: '--username ${auth_player_name} --gameDir ${game_directory}' }), profile, 'C:/mit leer', id);
    expect(legacy).toContain('C:/mit leer');
    expect(legacy).toContain('-Djava.library.path=n');
    expect(legacy).not.toContain('-XX:+UseZGC');
  });
  it('trennt Argumente', () => expect(splitArgs(' -Da="x y"  -b ')).toEqual(['-Da=x y', '-b']));
});

describe('Lizenzprüfung', () => {
  it('erkennt die Java Edition', () => {
    expect(ownsJavaEdition([{ name: 'game_minecraft' }])).toBe(true);
    expect(ownsJavaEdition([{ name: 'game_minecraft_bedrock' }, { name: 'product_dungeons' }])).toBe(false);
    expect(ownsJavaEdition([])).toBe(false);
  });
});

describe('Dateien', () => {
  it('weist Ausbruchsversuche ab', () => {
    for (const bad of ['../a', 'a/b', 'a\\b', '..', '', 'C:x']) expect(() => safeName(bad)).toThrow();
    expect(safeName('sodium+1.jar')).toBe('sodium+1.jar');
  });
  it('repariert ungültige Einstellungen', () => {
    const s = cleanSettings({ design: { accent: 'rot' }, soundboard: { volume: 99 }, browser: { homepage: 'javascript:1' }, performance: 'x' });
    expect(s.design.accent).toBe('#f2a93b');
    expect(s.soundboard.volume).toBe(1);
    expect(s.browser.homepage).toBe('https://www.google.com/');
    expect(s.performance.downloadConcurrency).toBe(12);
  });
  it('ändert nur verwaltete Spieloptionen', () => {
    const out = applyOptions('version:1\nmaxFps:60\nkey_key.jump:key.keyboard.space\n', { manage: true, maxFps: 120, renderDistance: 8, simulationDistance: 6, vsync: false, fullscreen: true });
    expect(out).toContain('maxFps:120');
    expect(out).not.toContain('maxFps:60');
    expect(out).toContain('key_key.jump:key.keyboard.space');
    expect(out).toContain('fullscreen:true');
  });
});

describe('Profile', () => {
  it('übernimmt nur HUD-Änderungen aus dem Spiel', () => {
    const store = new ProfileStore();
    const p = store.create('Test', '26.4.1', 'fabric');
    const file = join(instanceDir(p.id), 'config', 'nachtfalk.json');
    expect(store.importHud(p.id)).toBe(false);
    const hud = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...hud, scale: 1.7, editedInGame: true }));
    expect(store.importHud(p.id)).toBe(true);
    expect(new ProfileStore().get(p.id)!.hud.scale).toBe(1.7);
    expect(store.importHud(p.id)).toBe(false);
  });
  it('dupliziert ohne Welten und schützt das letzte Profil', () => {
    const store = new ProfileStore();
    const p = store.create('A', '26.4.1', 'fabric');
    expect(() => store.delete(p.id)).toThrow();
    mkdirSync(join(instanceDir(p.id), 'mods'));
    mkdirSync(join(instanceDir(p.id), 'saves'));
    writeFileSync(join(instanceDir(p.id), 'mods', 'x.jar'), 'x');
    const copy = store.duplicate(p.id);
    expect(existsSync(join(instanceDir(copy.id), 'mods', 'x.jar'))).toBe(true);
    expect(existsSync(join(instanceDir(copy.id), 'saves'))).toBe(false);
    store.delete(copy.id);
    expect(existsSync(instanceDir(copy.id))).toBe(false);
  });
});

describe('Mods', () => {
  it('liest, schaltet und entfernt Mods', () => {
    const jar = join(dir, 'meine-mod.jar');
    writeFileSync(jar, zipSync({ 'fabric.mod.json': strToU8('{"id":"m","name":"Meine Mod","version":"1.2","description":"Zeile\nzwei"}') }));
    expect(addLocalFiles('p', 'mod', [jar, join(dir, 'x.txt')])).toBe(1);
    expect(listContent('p', 'mod')[0]).toMatchObject({ name: 'Meine Mod', version: '1.2', description: 'Zeile zwei', enabled: true });
    toggleContent('p', 'mod', 'meine-mod.jar', false);
    expect(listContent('p', 'mod')[0]).toMatchObject({ file: 'meine-mod.jar.disabled', enabled: false });
    expect(() => removeContent('p', 'mod', '../../x.jar')).toThrow();
    removeContent('p', 'mod', 'meine-mod.jar.disabled');
    expect(listContent('p', 'mod')).toEqual([]);
    expect(existsSync(jar)).toBe(true);
  });
});

describe('Soundboard', () => {
  it('importiert, bearbeitet, kategorisiert und löscht', () => {
    const src = join(dir, 'Tröte.wav');
    writeFileSync(src, 'RIFF');
    const sounds = new Sounds(() => undefined);
    sounds.setCategories(['Allgemein', 'Memes']);
    const sound = sounds.import([src], 'Memes').sounds[0]!;
    expect(sound).toMatchObject({ name: 'Tröte', category: 'Memes' });
    sounds.import([src], 'Memes');
    sounds.update({ ...sound, name: 'Hupe', hotkey: 'Alt+1', volume: 5 });
    expect(sounds.find(sound.id)).toMatchObject({ name: 'Hupe', volume: 1 });
    expect(() => sounds.update({ ...sounds.library.sounds[1]!, hotkey: 'Alt+1' })).toThrow(/Hupe/);
    expect(() => sounds.import([join(dir, 'x.exe')], '')).toThrow(/Format/);
    sounds.setCategories(['Neu']);
    expect(new Sounds(() => undefined).find(sound.id)!.category).toBe('Neu');
    const path = sounds.path(sound);
    sounds.remove(sound.id);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(src)).toBe(true);
  });
  it('übersetzt Tastenkürzel', () => {
    const key = (key: string, code: string, mods = {}): string | null => toAccelerator({ key, code, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
    expect(key('Control', 'ControlLeft', { ctrlKey: true })).toBeNull();
    expect(key('!', 'Digit1', { ctrlKey: true, shiftKey: true })).toBe('Control+Shift+1');
    expect(key('z', 'KeyY', { altKey: true })).toBe('Alt+Z');
    expect(key('F9', 'F9')).toBe('F9');
    expect(key('5', 'Numpad5')).toBe('num5');
  });
});

describe('Spotify', () => {
  it('übersetzt Titel und Podcasts', () => {
    expect(toTrack(null)).toBeUndefined();
    expect(toTrack({ is_playing: true, progress_ms: 5, item: { name: 'S', duration_ms: 9, artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'Al', images: [{ url: 'g', width: 640 }, { url: 'k', width: 300 }] } } }))
      .toMatchObject({ title: 'S', artist: 'A, B', cover: 'k', playing: true });
    expect(toTrack({ is_playing: false, progress_ms: null, item: { name: 'E', duration_ms: 9, show: { name: 'Sendung', images: [] } } })).toMatchObject({ artist: 'Sendung', progressMs: 0 });
  });
  it('erklärt die Premium-Grenze', () => {
    const premium = explain(new HttpError(403, '{"error":{"reason":"PREMIUM_REQUIRED"}}', 'https://api.spotify.com'));
    expect(premium.premium).toBe(true);
    expect(premium.message).toMatch(/Premium/);
    expect(explain(new HttpError(403, '{}', 'https://api.spotify.com')).premium).toBe(false);
    expect(explain(new HttpError(404, '', 'https://api.spotify.com')).message).toMatch(/Gerät/);
  });
});

describe('Netzwerk', () => {
  let server: Server, base = '', hits = 0;
  let tokenBody = '';
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/token') {
        req.on('data', (c: Buffer) => { tokenBody += c.toString(); }).on('end', () => res.end('{"access_token":"at","refresh_token":"rt","expires_in":3600}'));
        return;
      }
      hits++;
      if (req.url === '/wackelig' && hits === 1) { res.writeHead(500).end(); return; }
      res.end('inhalt');
    });
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });

  it('wiederholt Downloads und prüft Hashes', async () => {
    const value = createHash('sha1').update('inhalt').digest('hex');
    await downloadAll([{ url: `${base}/wackelig`, path: join(dir, 'a'), hash: { algorithm: 'sha1', value } }]);
    expect(readFileSync(join(dir, 'a'), 'utf8')).toBe('inhalt');
    await expect(downloadAll([{ url: `${base}/x`, path: join(dir, 'b'), hash: { algorithm: 'sha1', value: '00' } }])).rejects.toThrow(/Prüfsumme/);
    expect(existsSync(join(dir, 'b'))).toBe(false);
    expect(existsSync(join(dir, 'b.part'))).toBe(false);
  });

  const start = (visit: (authUrl: URL) => Promise<void>, signal = new AbortController().signal) => authorize({
    authorizeUrl: 'https://anbieter.example/authorize', tokenUrl: `${base}/token`, clientId: 'cid', scope: 's', redirectHost: '127.0.0.1', redirectPath: '/callback', port: 0,
    openUrl: (url) => { void visit(new URL(url)); }, signal,
  });
  it('führt OAuth mit PKCE durch und lehnt falschen state ab', async () => {
    let wrong = 0, challenge: string | null = null;
    const tokens = await start(async (auth) => {
      const redirect = auth.searchParams.get('redirect_uri')!;
      challenge = auth.searchParams.get('code_challenge');
      wrong = (await fetch(`${redirect}?code=boese&state=falsch`)).status;
      await fetch(`${redirect}?code=gut&state=${auth.searchParams.get('state')}`);
    });
    expect(wrong).toBe(404);
    expect(tokens.access_token).toBe('at');
    const body = new URLSearchParams(tokenBody);
    expect(body.get('code')).toBe('gut');
    expect(challenge).toBe(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'));
  });
  it('bricht OAuth sauber ab', async () => {
    const abort = new AbortController();
    await expect(start(async () => { abort.abort(); }, abort.signal)).rejects.toThrow(/abgebrochen/);
    await expect(start(async (auth) => { await fetch(`${auth.searchParams.get('redirect_uri')}?error=access_denied&state=${auth.searchParams.get('state')}`); })).rejects.toThrow(/abgebrochen/);
  });

  it('löst Codes ohne Creator-Server über die feste Liste ein', async () => {
    const list = readFileSync(new URL('../../website/creators.json', import.meta.url), 'utf8');
    const server = createServer((_req, res) => { res.setHeader('Content-Type', 'application/json'); res.end(list); });
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
    const creators = new Creators(() => '', () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/creators.json`);
    expect(await creators.badges('ich', ['du'])).toEqual({});
    expect(await creators.redeem('nixda')).toMatchObject({ valid: false });
    expect(await creators.redeem(' smiley ')).toMatchObject({ valid: true, creator: { name: 'Smiley' } });
    expect(creators.state.code).toBe('SMILEY');
    expect(await creators.badges('ich', ['du'])).toEqual({ ich: 'SMILEY' });
    await creators.clear();
    expect(await creators.badges('ich', [])).toEqual({});
    server.close();
  });

  it('schützt die Verbindung zur Mod', async () => {
    const played: string[] = [];
    const bridge = new Bridge({ state: () => ({ sounds: [] }), playSound: (id) => { played.push(id); return id === 'da'; }, stopSounds: () => undefined, spotify: async () => { throw new Error('Kein aktives Gerät'); }, openBrowser: () => undefined, badges: async (self, players) => ({ [self]: 'SMILEY', count: String(players.length) }) });
    await bridge.start();
    bridge.writeFile(dir);
    const { port, token } = JSON.parse(readFileSync(join(dir, 'config', 'nachtfalk-bridge.json'), 'utf8')) as { port: number; token: string };
    const go = (method: string, path: string, headers = {}): Promise<Response> => fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...headers } });
    expect((await go('GET', '/state')).status).toBe(200);
    expect((await go('GET', '/state', { Authorization: 'Bearer falsch' })).status).toBe(403);
    expect((await go('GET', '/state', { Origin: 'https://boese.example' })).status).toBe(403);
    expect((await go('POST', '/sound/da')).status).toBe(200);
    expect((await go('POST', '/sound/weg')).status).toBe(404);
    const failed = await go('POST', '/spotify/play');
    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: 'Kein aktives Gerät' });
    expect(played).toEqual(['da', 'weg']);
    const id = '00000001-0000-0002-0000-000300000004';
    const ask = (body: string): Promise<Response> => fetch(`http://127.0.0.1:${port}/badges`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body });
    expect(await (await ask(JSON.stringify({ self: id, players: [id, 'kaputt'] }))).json()).toEqual({ badges: { [id]: 'SMILEY', count: '1' } });
    expect((await ask('{"self":"x"}')).status).toBe(400);
    expect((await ask('x'.repeat(20_000))).status).toBe(502);
    bridge.stop();
  });
});
