// Prüft ein echtes Update unter Windows: alte Version installieren, im Launcher auf "Update" klicken, neue Version muss danach laufen.
// Installiert Programme und beendet alle Nachtfalk-Prozesse, darum nur auf Wegwerf-Rechnern wie bei GitHub (CI=true).
// Aufruf: node scripts/update-test.mjs <altes Setup> <Ordner mit neuem Setup und latest.yml> <neue Version>
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

if (process.env.CI !== 'true') throw new Error('Dieser Test verändert installierte Programme und läuft nur in der CI.');
const [setup, feed, wanted] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const target = join(tmpdir(), 'nachtfalk-update');
const exe = join(target, 'Nachtfalk Client.exe');
const version = () => execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).trim();

const server = createServer((req, res) => {
  const file = join(feed, basename(new URL(req.url, 'http://x').pathname));
  console.log(`  Abruf: ${req.url}`);
  if (!existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Length': statSync(file).size });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

// /D muss als letztes Argument und ohne Anführungszeichen stehen.
spawnSync(resolve(setup), ['/S', '/currentuser', `/D=${target}`], { stdio: 'inherit', windowsVerbatimArguments: true });
for (let i = 0; i < 60 && !existsSync(exe); i++) await sleep(1000);
const before = version();
console.log(`  installiert: ${before}`);
const config = join(target, 'resources', 'app-update.yml');
const cache = /updaterCacheDirName:.*/.exec(readFileSync(config, 'utf8'))?.[0] ?? '';
writeFileSync(config, `provider: generic\nurl: http://127.0.0.1:${server.address().port}\n${cache}\n`);

const data = mkdtempSync(join(tmpdir(), 'nachtfalk-daten-'));
const app = spawn(exe, ['--remote-debugging-port=0', `--user-data-dir=${data}`]);
let out = '';
app.stdout.on('data', (c) => { out += c; });
app.stderr.on('data', (c) => { out += c; });
async function evaluate(expression) {
  const port = /127\.0\.0\.1:(\d+)/.exec(out)?.[1];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith('nf://'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  const value = await new Promise((r) => {
    ws.onmessage = (e) => r(JSON.parse(e.data).result?.result?.value);
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, userGesture: true } }));
  });
  ws.close();
  return value;
}
let clicked = '';
for (let i = 0; i < 60 && !clicked; i++) {
  await sleep(1000);
  clicked = await evaluate(`(() => { const b = document.querySelector('.update-button'); if (!b) return ''; b.click(); return b.innerText; })()`).catch(() => '') ?? '';
}
console.log(`  Knopf: ${clicked || 'nicht erschienen'}`);

let after = before, restarted = false;
for (let i = 0; i < 150 && clicked && !restarted; i++) {
  await sleep(1000);
  try { after = version(); } catch { continue; } // während des Austauschs fehlt die Datei kurz
  restarted = after.startsWith(wanted) && spawnSync('tasklist', ['/FI', 'IMAGENAME eq Nachtfalk Client.exe'], { encoding: 'utf8' }).stdout.includes('Nachtfalk Client.exe');
}
spawnSync('taskkill', ['/IM', 'Nachtfalk Client.exe', '/F'], { stdio: 'ignore' });
console.log(restarted ? `OK     Update von ${before} auf ${after}, Launcher läuft wieder` : `FEHLER Update: vorher ${before}, nachher ${after}\n${out.slice(-2000)}`);
process.exit(restarted ? 0 : 1);
