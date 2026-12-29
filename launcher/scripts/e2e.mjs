// Bedient den echten Launcher über das DevTools-Protokoll und legt Bildschirmfotos ab.
// Aufruf: node scripts/e2e.mjs <Ordner für Fotos>     (braucht Internet für Modrinth und Google)
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const shots = resolve(process.argv[2] ?? join(root, 'dist', 'shots'));
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'nachtfalk-e2e-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK    ' : 'FEHLER'} ${name}${detail ? `  (${detail})` : ''}`); };

// --- Vorbereitung: Test-Backend und zwei erzeugte Klänge ---
const { serve, openDatabase } = await import(pathToFileURL(join(root, '../backend/src/node.ts')));
const { sha256 } = await import(pathToFileURL(join(root, '../backend/src/app.ts')));
const backend = await serve({ port: 0, host: '127.0.0.1', db: openDatabase(':memory:'), adminKeyHash: await sha256('test'), sessionSecret: 'test', trustProxy: false });
const api = `http://127.0.0.1:${backend.address().port}`;
const login = await fetch(`${api}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"key":"test"}' });
const cookie = login.headers.get('set-cookie').split(';')[0];
for (const c of [
  { code: 'BEISPIEL', name: 'Beispiel-Creator', bio: 'Ein Testprofil für die Vorschau.', color: '#f2a93b', links: [{ label: 'Webseite', url: 'https://example.com' }] },
  { code: 'MUSTER', name: 'Mustermensch', bio: '', color: '#4aa8d8', links: [] },
]) await fetch(`${api}/api/admin/creators`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(c) });

function wav(freq, seconds) {
  const rate = 22050, n = Math.floor(rate * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin((i / rate) * freq * 2 * Math.PI) * 600, 44 + i * 2);
  return b;
}
mkdirSync(join(data, 'sounds'));
const sounds = [['Sieg', 'Spiel', 'Alt+F9'], ['Tür quietscht', 'Spiel', ''], ['Trommelwirbel', 'Reaktionen', ''], ['Gong', 'Reaktionen', '']].map(([name, category, hotkey], i) => {
  writeFileSync(join(data, 'sounds', `s${i}.wav`), wav(300 + i * 90, 3));
  return { id: `s${i}`, file: `s${i}.wav`, name, category, volume: 0.5, hotkey, addedAt: 0 };
});
writeFileSync(join(data, 'sounds.json'), JSON.stringify({ sounds, categories: ['Spiel', 'Reaktionen'] }));
writeFileSync(join(data, 'settings.json'), JSON.stringify({ backendUrl: api, soundboard: { volume: 0.2 } }));

// --- App starten und verbinden ---
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, [root, '--remote-debugging-port=0'], { env: { ...process.env, NACHTFALK_DATA_DIR: data }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
const port = await new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error(`App startet nicht:\n${output}`)), 20000);
  const read = (chunk) => { output += chunk; if (/GPU process exited/.test(chunk)) console.log('Hinweis: Grafikprozess an dieser Stelle neu gestartet'); const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(output); if (m) { clearTimeout(timer); done(m[1]); } };
  app.stdout.on('data', read); app.stderr.on('data', read);
});
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
async function until(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(150); } }
async function attach(filter) {
  const target = await until(async () => (await targets()).find(filter));
  if (!target) throw new Error('Ansicht nicht gefunden');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  return {
    close: () => ws.close(),
    eval: async (expression) => {
      const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'JS-Fehler');
      return result.result.value;
    },
    shot: async (name) => { const { result } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(shots, `${name}.png`), Buffer.from(result.data, 'base64')); },
  };
}

try {
  const ui = await attach((t) => t.url.startsWith('nf://app'));
  const js = (s) => JSON.stringify(s);
  const has = (text, ms) => until(() => ui.eval(`document.body.innerText.includes(${js(text)})`), ms);
  const click = (text, scope = 'button') => ui.eval(`(() => { const e = [...document.querySelectorAll(${js(scope)})].find((b) => (b.innerText.trim() === ${js(text)} || b.getAttribute('aria-label') === ${js(text)}) && !b.disabled); if (!e) throw new Error('Kein Knopf: ' + ${js(text)}); e.click(); return true; })()`);
  const type = (selector, value) => ui.eval(`(() => { const e = document.querySelector(${js(selector)}); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${js(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const nav = async (label) => { await click(label, '.rail button'); await sleep(700); };

  check('Startseite lädt', !!(await has('Nachtfalk', 20000)) && !!(await has('mit Fabric')));
  await sleep(1200);
  await ui.shot('01-start');
  check('Node ist in der Oberfläche nicht erreichbar', (await ui.eval('typeof require + typeof process')) === 'undefinedundefined');

  await nav('Profile');
  await ui.shot('02-profile');
  await click('Neues Profil'); await sleep(300);
  await type('dialog input', 'Survival'); await ui.shot('03-profil-dialog');
  await click('Profil erstellen');
  check('Profil anlegen', !!(await until(() => ui.eval(`document.querySelector('.detail h2').innerText === 'Survival'`))));
  await click('HUD', '[role=tab]'); await sleep(400);
  await ui.eval(`document.querySelector('.hud-toggles [role=switch][aria-label="Uhrzeit"]').click()`); await sleep(400);
  const profiles = JSON.parse(readFileSync(join(data, 'profiles.json'), 'utf8')).profiles;
  const survival = profiles.find((p) => p.name === 'Survival');
  check('HUD-Schalter wird gespeichert', survival.hud.elements.clock.enabled === true);
  check('Mod-Datei wird geschrieben', JSON.parse(readFileSync(join(data, 'instances', survival.id, 'config', 'nachtfalk.json'), 'utf8')).elements.clock.enabled === true);
  await ui.shot('04-hud');
  await click('Leistung', '[role=tab]'); await sleep(300); await ui.shot('05-leistung');

  await nav('Mods');
  await click('Auf Modrinth suchen', '[role=tab]');
  await until(() => ui.eval(`document.querySelectorAll('.content-list li').length > 5`));
  await type('.search input', 'sodium');
  await sleep(1500);
  await until(() => ui.eval(`document.querySelector('.content-list li b')?.innerText === 'Sodium'`));
  await ui.shot('06-modrinth');
  await click('Leistungspaket');
  check('Leistungspaket installieren', !!(await has('Leistungs-Mods installiert', 60000)), await ui.eval(`document.querySelector('.toast')?.innerText ?? ''`));
  await ui.eval(`document.querySelectorAll('.toolbar [role=tab]')[3].click()`); await sleep(700);
  check('Mods erscheinen in der Liste', (await ui.eval(`document.querySelectorAll('.content-list li').length`)) >= 5);
  await ui.eval(`document.querySelector('.content-list [role=switch]').click()`); await sleep(500);
  check('Mod abschalten', (await ui.eval(`document.querySelectorAll('.content-list li.off').length`)) === 1);
  await ui.shot('07-mods');

  await nav('Sounds');
  await ui.eval(`document.querySelectorAll('.toast button').forEach((b) => b.click())`); await sleep(400);
  await ui.eval(`document.querySelector('.pad-hit').click()`); await sleep(600);
  check('Sound spielt', (await ui.eval(`document.querySelectorAll('.pad.playing').length`)) === 1);
  await ui.shot('08-soundboard');
  await click('Alles stoppen'); await sleep(200);
  check('Sound stoppt', (await ui.eval(`document.querySelectorAll('.pad.playing').length`)) === 0);
  await click('Gong bearbeiten'); await sleep(300);
  await type('dialog input', 'Großer Gong'); await ui.shot('09-sound-dialog'); await click('Speichern');
  check('Sound umbenennen', !!(await has('Großer Gong')));

  await nav('Creator');
  await type('.code', 'FALSCH1'); await click('Code einlösen');
  check('Ungültiger Code wird angezeigt', !!(await has('Diesen Code gibt es nicht')));
  await type('.code', 'beispiel'); await click('Code einlösen');
  check('Gültiger Code wird angezeigt', !!(await has('Gültig: Du unterstützt jetzt Beispiel-Creator')));
  await sleep(300); await ui.shot('10-creator');

  await nav('Spotify');
  check('Spotify erklärt fehlende Client-ID', !!(await has('Spotify braucht eine Client-ID')));
  await ui.shot('11-spotify');

  await nav('Browser');
  const web = await attach((t) => t.type === 'page' && /google\./.test(t.url));
  check('Browser öffnet Google', true);
  await sleep(1500); await web.shot('12-google'); await ui.shot('12-browser');
  await type('.address', 'example.com');
  await ui.eval(`document.querySelector('.address').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  check('Adressleiste öffnet Seite', !!(await until(async () => (await targets()).some((t) => t.url === 'https://example.com/'))));
  await until(() => ui.eval(`!document.querySelector('[aria-label="Zurück"]').disabled`));
  await click('Zurück');
  check('Zurück-Knopf', !!(await until(async () => !(await targets()).some((t) => t.url === 'https://example.com/'))));
  await click('Neuer Tab');
  check('Zweiter Tab', !!(await until(() => ui.eval(`document.querySelectorAll('.browser-tabs [role=tab]').length === 2`))));
  await type('.address', 'minecraft redstone uhr');
  await ui.eval(`document.querySelector('.address').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  const search = await until(async () => (await targets()).find((t) => /google\.[a-z.]+\/(search|sorry)/.test(t.url)));
  check('Google-Suche', !!search && !search.url.includes('/sorry'), search?.url.slice(0, 60));
  check('Webseite sieht keine Client-Schnittstelle', (await web.eval('typeof window.nachtfalk')) === 'undefined');
  web.close();

  await nav('Optionen');
  for (const [label, name] of [['Design', '13-design'], ['Soundboard', '14-opt-sound'], ['Browser', '15-opt-browser'], ['Account', '16-account'], ['Minecraft', '17-minecraft'], ['Leistung', '18-opt-leistung'], ['Benachrichtigungen', '19-benachrichtigungen']]) {
    await click(label, '.list-pane button'); await sleep(350); await ui.shot(name);
  }
  await click('Design', '.list-pane button'); await sleep(200);
  await click('Farbe #5fbf8f'); await sleep(600);
  check('Akzentfarbe wird gespeichert', JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).design.accent === '#5fbf8f');
  await nav('Spielen'); await sleep(900); await ui.shot('20-start-gruen');
  // Zeilen aus Chromiums eigenem C++-Protokoll ("…:ERROR:datei.cc") sind keine Fehler unseres Codes; sie werden nur angezeigt.
  const suspicious = output.split('\n').filter((l) => /error|exception/i.test(l) && !/DevTools/.test(l));
  const chromium = suspicious.filter((l) => /:ERROR:[^\s]+\.cc:\d+\]/.test(l));
  const errors = suspicious.filter((l) => !chromium.includes(l));
  if (chromium.length) console.log(`Hinweis: ${chromium.length} Chromium-Meldung(en), z. B. ${chromium[0].trim().slice(0, 200)}`);
  check('Keine Fehler im Hauptprozess', errors.length === 0, errors.slice(0, 3).join(' | ').slice(0, 400));
} catch (error) {
  check('Durchlauf', false, error.stack);
  console.log(output.slice(-2000));
} finally {
  const gone = new Promise((r) => app.once('exit', r));
  app.kill();
  await Promise.race([gone, sleep(4000)]);
  backend.close();
  await sleep(500);
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(`${results.filter(Boolean).length} von ${results.length} Prüfungen bestanden. Fotos: ${shots}`);
process.exit(results.every(Boolean) ? 0 : 1);
