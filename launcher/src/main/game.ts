import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, platform, setPriority, constants } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { GameOptions, GameState, Profile } from '../shared/types';
import { ensureClientMod } from './content';
import { instanceDir, writeJson } from './store';
import { buildArguments, fabricJson, gcArgs, install, splitArgs, type LaunchIdentity } from './versions';

/** Ändert nur die verwalteten Zeilen der options.txt; alles andere bleibt, wie es der Spieler eingestellt hat. */
export function applyOptions(text: string, o: GameOptions): string {
  const values: Record<string, string> = {
    maxFps: String(o.maxFps), renderDistance: String(o.renderDistance), simulationDistance: String(o.simulationDistance),
    enableVsync: String(o.vsync), fullscreen: String(o.fullscreen),
  };
  const lines = text.split(/\r?\n/).filter(Boolean).map((line) => {
    const key = line.slice(0, line.indexOf(':'));
    if (!(key in values)) return line;
    const next = `${key}:${values[key]}`;
    delete values[key];
    return next;
  });
  return [...lines, ...Object.entries(values).map(([k, v]) => `${k}:${v}`)].join('\n') + '\n';
}

export interface GameDeps {
  resources: string;
  concurrency: () => number;
  highPriority: () => boolean;
  identity: () => Promise<LaunchIdentity>;
  prepareBridge: (gameDir: string) => void;
  onState: (state: GameState) => void;
  onLog: (line: string) => void;
  onExit: (profile: Profile, code: number | null, seconds: number) => void;
}

export class Game {
  state: GameState = { status: 'idle' };
  readonly logs: string[] = [];
  private abort?: AbortController;
  private lastProgress = 0;
  constructor(private deps: GameDeps) {}

  async launch(profile: Profile): Promise<void> {
    await this.prepare(profile, async (signal, progress) => {
      progress('Anmeldung und Lizenz werden geprüft');
      const identity = await this.deps.identity();
      const gameDir = instanceDir(profile.id);
      const inst = await install(profile, gameDir, { concurrency: this.deps.concurrency(), signal, onProgress: progress });
      await this.setupInstance(profile, signal, progress);
      signal.throwIfAborted();
      this.start(profile, inst.java, buildArguments(inst, profile, gameDir, identity), gameDir, identity.accessToken);
    });
  }

  /**
   * Legt das Profil im offiziellen Minecraft Launcher an. Die Anmeldung übernimmt dann Mojangs eigener Launcher,
   * darum funktioniert dieser Weg auch ohne freigeschaltete Client-ID.
   */
  async installOfficial(profile: Profile): Promise<void> {
    const files = officialProfileFiles();
    if (!files.length) throw new Error('Der offizielle Minecraft Launcher wurde nicht gefunden. Installiere ihn und starte ihn einmal.');
    await this.prepare(profile, async (signal, progress) => {
      progress('Profil wird vorbereitet');
      let versionId = profile.mcVersion;
      if (profile.loader === 'fabric') {
        const json = await fabricJson(profile.mcVersion);
        versionId = json.id;
        writeJson(join(officialDir(), 'versions', json.id, `${json.id}.json`), json);
      }
      await this.setupInstance(profile, signal, progress);
      for (const file of files) {
        const data = JSON.parse(readFileSync(file, 'utf8')) as { profiles?: Record<string, Record<string, unknown>> };
        copyFileSync(file, `${file}.nachtfalk-sicherung`);
        const key = `nachtfalk-${profile.id}`;
        const now = new Date().toISOString();
        data.profiles = {
          ...data.profiles,
          [key]: {
            created: new Date(profile.createdAt).toISOString(), ...data.profiles?.[key],
            name: `Nachtfalk: ${profile.name}`, type: 'custom', icon: 'Furnace', lastUsed: now, lastVersionId: versionId,
            gameDir: instanceDir(profile.id),
            javaArgs: [`-Xmx${profile.memoryMb}M`, ...gcArgs(profile.gc, profile.loader === 'fabric' ? 21 : 8), ...splitArgs(profile.jvmArgs)].join(' '),
            resolution: { width: profile.width, height: profile.height },
          },
        };
        writeJson(file, data);
      }
      this.update({ status: 'idle' });
    });
  }

  cancel(): void { this.abort?.abort(); }

  private async prepare(profile: Profile, work: (signal: AbortSignal, progress: (step: string, fraction?: number) => void) => Promise<void>): Promise<void> {
    if (this.state.status !== 'idle') throw new Error('Das Spiel läuft bereits oder wird gerade vorbereitet.');
    this.abort = new AbortController();
    const progress = (step: string, fraction?: number): void => {
      // Höchstens zehn Meldungen pro Sekunde, damit die Oberfläche flüssig bleibt.
      const now = Date.now();
      if (step === this.state.step && fraction !== 1 && now - this.lastProgress < 100) return;
      this.lastProgress = now;
      this.update({ status: 'preparing', profileId: profile.id, step, progress: fraction });
    };
    this.update({ status: 'preparing', profileId: profile.id, step: 'Start wird vorbereitet' });
    try {
      await work(this.abort.signal, progress);
    } catch (error) {
      this.update({ status: 'idle' });
      throw this.abort.signal.aborted ? new Error('Vorgang abgebrochen.') : error;
    }
  }

  private async setupInstance(profile: Profile, signal: AbortSignal, progress: (step: string) => void): Promise<void> {
    const dir = instanceDir(profile.id);
    mkdirSync(dir, { recursive: true });
    if (profile.loader === 'fabric') {
      progress('Mods werden vorbereitet');
      await ensureClientMod(profile, this.deps.resources, signal);
    }
    if (profile.options.manage) {
      const file = join(dir, 'options.txt');
      writeFileSync(file, applyOptions(existsSync(file) ? readFileSync(file, 'utf8') : '', profile.options));
    }
    this.deps.prepareBridge(dir);
  }

  private start(profile: Profile, java: string, args: string[], cwd: string, secret: string): void {
    this.logs.length = 0;
    const child = spawn(java, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: platform() !== 'win32' });
    const startedAt = Date.now();
    const log = (line: string): void => {
      const clean = line.replaceAll(secret, '***');
      this.logs.push(clean);
      if (this.logs.length > 2000) this.logs.shift();
      this.deps.onLog(clean);
    };
    let finished = false;
    const finish = (code: number | null): void => {
      if (finished) return;
      finished = true;
      this.update({ status: 'idle' });
      this.deps.onExit(profile, code, (Date.now() - startedAt) / 1000);
    };
    child.once('spawn', () => {
      if (this.deps.highPriority() && child.pid) {
        try { setPriority(child.pid, constants.priority.PRIORITY_ABOVE_NORMAL); } catch { /* fehlende Rechte sind unkritisch */ }
      }
      this.update({ status: 'running', profileId: profile.id, startedAt });
    });
    child.once('error', (error) => { log(`Start fehlgeschlagen: ${error.message}`); finish(-1); });
    child.once('exit', finish);
    for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream! }).on('line', log);
  }

  private update(state: GameState): void { this.state = state; this.deps.onState(state); }
}

export function officialDir(): string {
  if (platform() === 'win32') return join(process.env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming'), '.minecraft');
  if (platform() === 'darwin') return join(homedir(), 'Library', 'Application Support', 'minecraft');
  return join(homedir(), '.minecraft');
}
export const officialProfileFiles = (): string[] =>
  ['launcher_profiles.json', 'launcher_profiles_microsoft_store.json'].map((f) => join(officialDir(), f)).filter(existsSync);

/** Startet den offiziellen Launcher (Installationsprogramm oder Microsoft-Store-Fassung). */
export async function openOfficialLauncher(openPath: (path: string) => Promise<string>): Promise<void> {
  if (platform() === 'win32') {
    const exe = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Minecraft Launcher', 'MinecraftLauncher.exe');
    if (existsSync(exe)) { spawn(exe, [], { cwd: dirname(exe), detached: true, stdio: 'ignore' }).unref(); return; }
    spawn('explorer.exe', ['shell:AppsFolder\\Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft'], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  const failed = new Error('Der offizielle Launcher konnte nicht gestartet werden. Öffne ihn selbst und wähle dort das Nachtfalk-Profil.');
  if (platform() === 'darwin') {
    if (await openPath('/Applications/Minecraft.app')) throw failed;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('minecraft-launcher', [], { detached: true, stdio: 'ignore' });
    child.once('error', () => reject(failed));
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}
