// Installiert eine echte Minecraft-Version samt Client-Mod und prüft, ob das Spiel damit hochfährt.
// Es wird NICHT gespielt: Ohne Anmeldung wird das Spiel beendet, sobald es seine Oberfläche geladen hat.
// Ältere Versionen brechen ohne Anmeldung schon vorher mit "Missing required option(s)" ab. Auch dann sind alle Klassen da.
// Aufruf: node scripts/check-install.mjs <Version> <fabric|vanilla> [Datenordner] [--leistung]
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const withPack = process.argv.includes('--leistung');
const [mcVersion = '26.4.1', loader = 'fabric', given] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const data = given ?? mkdtempSync(join(tmpdir(), 'nachtfalk-install-'));
const bundle = join(data, `check-${loader}-${mcVersion}.mjs`);
mkdirSync(data, { recursive: true });
await build({
  stdin: {
    contents: `export * from './src/main/versions'; export { setDataRoot, instanceDir } from './src/main/store'; export { ensureClientMod, installPerformancePack } from './src/main/content';`,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning',
});
const { install, setDataRoot, instanceDir, ensureClientMod, installPerformancePack } = await import(pathToFileURL(bundle));
setDataRoot(data);
const profile = { id: `pruefung-${loader}-${mcVersion}${withPack ? '-leistung' : ''}`, mcVersion, loader };
const game = instanceDir(profile.id);
mkdirSync(game, { recursive: true });

const start = Date.now();
let last = '';
const inst = await install(profile, game, {
  concurrency: 24, signal: new AbortController().signal,
  onProgress: (s) => { if (s !== last) console.log(`  ${last = s}`); },
});
console.log(`  installiert in ${Math.round((Date.now() - start) / 1000)} s, ${inst.classpath.length} Bibliotheken`);
if (withPack) console.log('  Leistungspaket:', JSON.stringify(await installPerformancePack(profile)));
const clientMod = await ensureClientMod(profile, join(root, 'resources'));
console.log(`  Client-Mod eingebaut: ${clientMod ? 'ja' : 'nein, passt nicht zu dieser Version'}`);
if (clientMod) console.log(`  Mods im Profil: ${readdirSync(join(game, 'mods')).join(', ')}`);

const { text, reached } = await new Promise((resolve) => {
  const child = spawn(inst.java.replace('javaw.exe', 'java.exe'),
    [`-Djava.library.path=${inst.nativesDir}`, '-cp', inst.classpath.join(delimiter), inst.version.mainClass,
      '--version', mcVersion, '--accessToken', '0', '--gameDir', game, '--assetsDir', inst.assetsDir, '--assetIndex', inst.version.assetIndex?.id ?? 'legacy'],
    { cwd: game });
  let text = '', reached = false;
  const finish = () => { clearTimeout(timer); resolve({ text, reached }); };
  const timer = setTimeout(() => child.kill(), 90_000);
  const read = (chunk) => {
    text += chunk;
    // Der Atlas der Oberfläche entsteht erst, wenn Grafik, Mods und Ressourcen geladen sind.
    if (!reached && /textures\/atlas\/gui/.test(text)) { reached = true; setTimeout(() => child.kill(), 4000); }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  child.once('error', (error) => { text += error.message; finish(); });
  child.once('close', finish);
});

const crashed = /Game crashed|Incompatible mods|Mixin apply .*failed|entrypoint.*threw|Could not execute entrypoint/i.test(text);
const loadedMod = /- nachtfalk \d/.test(text);
const ok = !crashed && (reached || (!clientMod && /Missing required option/.test(text))) && (!clientMod || loadedMod);
console.log(`${ok ? 'OK    ' : 'FEHLER'} ${mcVersion} (${loader}): ${reached ? 'Spiel fährt bis zur Oberfläche hoch' : 'Oberfläche nicht erreicht'}${clientMod ? `, Client-Mod ${loadedMod ? 'geladen' : 'NICHT geladen'}` : ''}`);
if (!ok) console.log(text.slice(-4000));
if (!given) rmSync(data, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
