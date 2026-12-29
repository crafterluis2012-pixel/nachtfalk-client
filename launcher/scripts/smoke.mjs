// Startet das fertig gepackte Programm mit eigenem Testordner und prüft, ob die Oberfläche erscheint.
// Aufruf: node scripts/smoke.mjs <Programmdatei> [zusätzliche Electron-Schalter]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [exe, ...flags] = process.argv.slice(2);
const data = mkdtempSync(join(tmpdir(), 'nachtfalk-start-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = spawn(exe, ['--remote-debugging-port=0', `--user-data-dir=${data}`, ...flags]);
let out = '', failed = '';
app.stdout.on('data', (c) => { out += c; });
app.stderr.on('data', (c) => { out += c; });
app.once('error', (e) => { failed = e.message; });
app.once('exit', (code) => { failed ||= `beendet mit Code ${code}`; });

async function readPage() {
  const port = /127\.0\.0\.1:(\d+)/.exec(out)?.[1];
  if (!port) return '';
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.url.startsWith('nf://'));
  if (!page) return '';
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  const text = await new Promise((r) => {
    ws.onmessage = (e) => r(JSON.parse(e.data).result?.result?.value ?? '');
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'document.body.innerText', returnByValue: true } }));
  });
  ws.close();
  return text;
}

let ok = false;
for (const end = Date.now() + 45_000; !ok && !failed && Date.now() < end; await sleep(500)) {
  const text = await readPage().catch(() => '');
  ok = text.includes('Spielordner') && text.includes('Protokoll');
}
console.log(ok ? 'OK     Gepacktes Programm startet' : `FEHLER Gepacktes Programm startet nicht: ${failed || 'Zeitüberschreitung'}\n${out.slice(-3000)}`);
app.kill();
await sleep(1500);
try { rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Testordner liegt im Temp-Verzeichnis */ }
process.exit(ok ? 0 : 1);
