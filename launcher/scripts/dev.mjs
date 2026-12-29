// Baut bei jeder Aenderung neu und startet den Launcher frisch.
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const electron = createRequire(import.meta.url)('electron');
let app, timer, busy = false, again = false;

const run = async () => {
  if (busy) { again = true; return; }
  busy = true;
  const code = await new Promise((done) => spawn(process.execPath, [join(root, 'scripts/build.mjs')], { stdio: 'inherit' }).on('exit', done));
  if (code === 0) {
    if (app && app.exitCode === null) { const gone = new Promise((done) => app.once('exit', done)); app.kill(); await gone; }
    app = spawn(electron, [root], { stdio: 'inherit' });
  }
  busy = false;
  if (again) { again = false; void run(); }
};
watch(join(root, 'src'), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(run, 200); });
void run();