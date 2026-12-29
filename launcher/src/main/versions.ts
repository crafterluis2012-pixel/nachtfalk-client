import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { arch, platform, release } from 'node:os';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';
import type { Profile, VersionInfo } from '../shared/types';
import { downloadAll, getJson, request, type Download } from './net';
import { dataPath, readJson, safeName, writeJson } from './store';

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const JAVA_INDEX = 'https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';
const FABRIC = 'https://meta.fabricmc.net/v2/versions';
const ASSETS = 'https://resources.download.minecraft.net';

export interface Rule { action: 'allow' | 'disallow'; os?: { name?: string; arch?: string; version?: string }; features?: Record<string, boolean> }
interface Artifact { path?: string; url: string; sha1?: string; size?: number }
export interface Library {
  name: string;
  url?: string;
  sha1?: string;
  size?: number;
  rules?: Rule[];
  natives?: Record<string, string>;
  extract?: { exclude?: string[] };
  downloads?: { artifact?: Artifact; classifiers?: Record<string, Artifact> };
}
export type Argument = string | { rules: Rule[]; value: string | string[] };
export interface VersionJson {
  id: string;
  inheritsFrom?: string;
  type: string;
  mainClass: string;
  libraries: Library[];
  arguments?: { game?: Argument[]; jvm?: Argument[] };
  minecraftArguments?: string;
  assets?: string;
  assetIndex?: Artifact & { id: string };
  downloads?: { client: Artifact };
  javaVersion?: { component: string; majorVersion: number };
  logging?: { client?: { argument: string; file: Artifact & { id: string } } };
}
interface Manifest { latest: { release: string; snapshot: string }; versions: { id: string; type: string; url: string; sha1: string; releaseTime: string }[] }

const OS_NAME = platform() === 'win32' ? 'windows' : platform() === 'darwin' ? 'osx' : 'linux';
const OS_ARCH = arch() === 'ia32' ? 'x86' : arch();

/** Wertet die Regeln aus, mit denen Mojang Bibliotheken und Argumente je Betriebssystem freischaltet. */
export function rulesAllow(rules: Rule[] | undefined, features: Record<string, boolean> = {}): boolean {
  if (!rules?.length) return true;
  let allowed = false;
  for (const rule of rules) {
    const os = rule.os;
    const matches =
      (!os?.name || os.name === OS_NAME) &&
      (!os?.arch || os.arch === OS_ARCH) &&
      (!os?.version || new RegExp(os.version).test(release())) &&
      Object.entries(rule.features ?? {}).every(([k, v]) => (features[k] ?? false) === v);
    if (matches) allowed = rule.action === 'allow';
  }
  return allowed;
}

export function mavenPath(name: string): string {
  const [coords, ext = 'jar'] = name.split('@');
  const [group, artifact, version, classifier] = coords!.split(':');
  return `${group!.replaceAll('.', '/')}/${artifact}/${version}/${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
}
const libraryKey = (name: string): string => {
  const [group, artifact, , classifier = ''] = name.split(':');
  return `${group}:${artifact}:${classifier}`;
};

/** Verbindet eine Loader-Version (z. B. Fabric) mit der Minecraft-Version, auf der sie aufbaut. */
export function mergeVersions(child: VersionJson, parent: VersionJson): VersionJson {
  const own = new Set(child.libraries.map((l) => libraryKey(l.name)));
  return {
    ...parent,
    ...child,
    libraries: [...child.libraries, ...parent.libraries.filter((l) => !own.has(libraryKey(l.name)))],
    arguments: parent.arguments || child.arguments ? {
      game: [...(parent.arguments?.game ?? []), ...(child.arguments?.game ?? [])],
      jvm: [...(parent.arguments?.jvm ?? []), ...(child.arguments?.jvm ?? [])],
    } : undefined,
  };
}

let manifestCache: { at: number; value: Manifest } | undefined;
async function manifest(): Promise<Manifest> {
  if (manifestCache && Date.now() - manifestCache.at < 600_000) return manifestCache.value;
  const file = dataPath('cache', 'manifest.json');
  try {
    const value = await getJson<Manifest>(MANIFEST);
    writeJson(file, value);
    manifestCache = { at: Date.now(), value };
    return value;
  } catch (error) {
    const cached = readJson<Manifest | null>(file, null);
    if (cached) return cached;
    throw error;
  }
}

async function fabricGameVersions(): Promise<Set<string>> {
  const file = dataPath('cache', 'fabric-games.json');
  try {
    const list = (await getJson<{ version: string }[]>(`${FABRIC}/game`)).map((v) => v.version);
    writeJson(file, list);
    return new Set(list);
  } catch {
    return new Set(readJson<string[]>(file, []));
  }
}

const versionFile = (id: string, ext: string): string => dataPath('versions', safeName(id), `${safeName(id)}.${ext}`);

export async function listVersions(): Promise<VersionInfo[]> {
  const [m, fabric] = await Promise.all([manifest(), fabricGameVersions()]);
  return m.versions
    .filter((v) => v.type === 'release' || v.type === 'snapshot')
    .map((v) => ({
      id: v.id,
      type: v.type as VersionInfo['type'],
      releaseTime: v.releaseTime,
      fabric: fabric.has(v.id),
      installed: existsSync(versionFile(v.id, 'jar')),
    }));
}
export const latestRelease = async (): Promise<string> => (await manifest()).latest.release;

async function vanillaJson(id: string): Promise<VersionJson> {
  const file = versionFile(id, 'json');
  const cached = readJson<VersionJson | null>(file, null);
  if (cached) return cached;
  const entry = (await manifest()).versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Minecraft ${id} gibt es nicht.`);
  await downloadAll([{ url: entry.url, path: file, hash: { algorithm: 'sha1', value: entry.sha1 } }]);
  return JSON.parse(await readFile(file, 'utf8')) as VersionJson;
}

export async function fabricJson(mcVersion: string): Promise<VersionJson> {
  const file = dataPath('cache', `fabric-${safeName(mcVersion)}.json`);
  try {
    const loaders = await getJson<{ loader: { version: string; stable: boolean } }[]>(`${FABRIC}/loader/${encodeURIComponent(mcVersion)}`);
    const pick = loaders.find((l) => l.loader.stable) ?? loaders[0];
    if (!pick) throw new Error(`Für Minecraft ${mcVersion} gibt es noch kein Fabric.`);
    const json = await getJson<VersionJson>(`${FABRIC}/loader/${encodeURIComponent(mcVersion)}/${pick.loader.version}/profile/json`);
    writeJson(file, json);
    return json;
  } catch (error) {
    const cached = readJson<VersionJson | null>(file, null);
    if (cached) return cached;
    throw error;
  }
}

export async function resolveVersion(mcVersion: string, loader: Profile['loader']): Promise<VersionJson> {
  const base = await vanillaJson(mcVersion);
  return loader === 'fabric' ? mergeVersions(await fabricJson(mcVersion), base) : base;
}

export interface Installation {
  version: VersionJson;
  mcVersion: string;
  java: string;
  classpath: string[];
  nativesDir: string;
  assetsDir: string;
  gameAssets: string;
  loggingFile?: string;
}
export type Progress = (step: string, fraction?: number) => void;

function toDownload(a: Artifact, path: string): Download {
  return { url: a.url, path, size: a.size, hash: a.sha1 ? { algorithm: 'sha1', value: a.sha1 } : undefined };
}

async function installJava(component: string, concurrency: number, signal: AbortSignal, onProgress: Progress): Promise<string> {
  const key = OS_NAME === 'windows' ? (OS_ARCH === 'arm64' ? 'windows-arm64' : OS_ARCH === 'x86' ? 'windows-x86' : 'windows-x64')
    : OS_NAME === 'osx' ? (OS_ARCH === 'arm64' ? 'mac-os-arm64' : 'mac-os') : 'linux';
  const dir = dataPath('java', component);
  const exe = OS_NAME === 'windows' ? join(dir, 'bin', 'javaw.exe')
    : OS_NAME === 'osx' ? join(dir, 'jre.bundle', 'Contents', 'Home', 'bin', 'java') : join(dir, 'bin', 'java');
  const marker = join(dir, '.vollstaendig');
  if (existsSync(marker) && existsSync(exe)) return exe;
  const index = await getJson<Record<string, Record<string, { manifest: Artifact }[]>>>(JAVA_INDEX);
  const entry = index[key]?.[component]?.[0];
  if (!entry) throw new Error(`Mojang bietet für dieses System kein Java (${component}) an.`);
  const list = await getJson<{ files: Record<string, { type: string; target?: string; executable?: boolean; downloads?: { raw: Artifact } }> }>(entry.manifest.url);
  const files = Object.entries(list.files).filter(([path, f]) => f.type === 'file' && f.downloads && !path.split('/').includes('..'));
  await downloadAll(files.map(([path, f]) => toDownload(f.downloads!.raw, join(dir, path))), {
    concurrency, signal, onProgress: (d, t) => onProgress('Java wird geladen', d / t),
  });
  if (OS_NAME !== 'windows') {
    const { chmod } = await import('node:fs/promises');
    await Promise.all(files.filter(([, f]) => f.executable).map(([path]) => chmod(join(dir, path), 0o755)));
    // Unter Linux und macOS enthält das Java-Paket Verknüpfungen. Sie dürfen nur innerhalb des Ordners bleiben.
    for (const [path, f] of Object.entries(list.files)) {
      if (f.type !== 'link' || !f.target) continue;
      const link = resolve(dir, path);
      if (![link, resolve(dirname(link), f.target)].every((p) => p.startsWith(resolve(dir) + sep))) continue;
      await mkdir(dirname(link), { recursive: true });
      await rm(link, { force: true });
      await symlink(f.target, link);
    }
  }
  await writeFile(marker, new Date().toISOString());
  return exe;
}

/** Lädt alles, was zum Start nötig ist: Client, Bibliotheken, Assets und die passende Java-Version. */
export async function install(
  profile: Pick<Profile, 'mcVersion' | 'loader'>, gameDir: string,
  options: { concurrency: number; signal: AbortSignal; onProgress: Progress },
): Promise<Installation> {
  const { concurrency, signal, onProgress } = options;
  onProgress('Versionsdaten werden gelesen');
  const version = await resolveVersion(profile.mcVersion, profile.loader);
  const clientJar = versionFile(profile.mcVersion, 'jar');
  const libDir = dataPath('libraries');
  const nativesDir = dataPath('natives', safeName(profile.mcVersion));

  const downloads: Download[] = [];
  if (version.downloads) downloads.push(toDownload(version.downloads.client, clientJar));
  const classpath: string[] = [];
  const nativeJars: { path: string; exclude: string[] }[] = [];
  for (const lib of version.libraries) {
    if (!rulesAllow(lib.rules)) continue;
    const artifact = lib.downloads?.artifact;
    if (artifact?.url || (!lib.downloads && !lib.natives)) {
      const rel = artifact?.path ?? mavenPath(lib.name);
      const base = (lib.url ?? 'https://libraries.minecraft.net/').replace(/\/?$/, '/');
      const path = join(libDir, rel);
      downloads.push(artifact ? toDownload(artifact, path) : toDownload({ url: base + rel, sha1: lib.sha1, size: lib.size }, path));
      classpath.push(path);
    }
    const classifier = lib.natives?.[OS_NAME]?.replace('${arch}', OS_ARCH === 'x86' ? '32' : '64');
    const native = classifier ? lib.downloads?.classifiers?.[classifier] : undefined;
    if (native) {
      const path = join(libDir, native.path ?? mavenPath(`${lib.name}:${classifier}`));
      downloads.push(toDownload(native, path));
      nativeJars.push({ path, exclude: lib.extract?.exclude ?? [] });
    }
  }
  classpath.push(clientJar);

  let loggingFile: string | undefined;
  const logging = version.logging?.client;
  if (logging) {
    loggingFile = dataPath('assets', 'log_configs', safeName(logging.file.id));
    downloads.push(toDownload(logging.file, loggingFile));
  }
  await downloadAll(downloads, { concurrency, signal, onProgress: (d, t) => onProgress('Spieldateien werden geladen', d / t) });

  await mkdir(nativesDir, { recursive: true });
  for (const jar of nativeJars) {
    const files = unzipSync(await readFile(jar.path), {
      filter: (f) => !f.name.endsWith('/') && !f.name.split('/').includes('..') && !jar.exclude.some((e) => f.name.startsWith(e)),
    });
    for (const [name, content] of Object.entries(files)) {
      const target = join(nativesDir, name);
      if (existsSync(target)) continue;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content);
    }
  }

  const assetsDir = dataPath('assets');
  let gameAssets = assetsDir;
  if (version.assetIndex) {
    const indexId = safeName(version.assetIndex.id);
    const indexFile = join(assetsDir, 'indexes', `${indexId}.json`);
    await downloadAll([toDownload(version.assetIndex, indexFile)], { signal });
    const index = JSON.parse(await readFile(indexFile, 'utf8')) as {
      virtual?: boolean; map_to_resources?: boolean; objects: Record<string, { hash: string; size: number }>;
    };
    const objectPath = (hash: string): string => join(assetsDir, 'objects', hash.slice(0, 2), hash);
    await downloadAll(Object.values(index.objects).map((o) => ({
      url: `${ASSETS}/${o.hash.slice(0, 2)}/${o.hash}`, path: objectPath(o.hash), size: o.size,
      hash: { algorithm: 'sha1' as const, value: o.hash },
    })), { concurrency: concurrency * 2, signal, onProgress: (d, t) => onProgress('Klänge und Texturen werden geladen', d / t) });
    // Sehr alte Versionen erwarten die Assets mit ihren echten Namen.
    if (index.virtual || index.map_to_resources) {
      gameAssets = index.map_to_resources ? join(gameDir, 'resources') : join(assetsDir, 'virtual', indexId);
      for (const [name, o] of Object.entries(index.objects)) {
        const target = join(gameAssets, name);
        if (name.split('/').includes('..') || existsSync(target)) continue;
        await mkdir(dirname(target), { recursive: true });
        await copyFile(objectPath(o.hash), target);
      }
    }
  }

  const java = await installJava(version.javaVersion?.component ?? 'jre-legacy', concurrency, signal, onProgress);
  return { version, mcVersion: profile.mcVersion, java, classpath, nativesDir, assetsDir, gameAssets, loggingFile };
}

export interface LaunchIdentity { uuid: string; name: string; accessToken: string; clientId: string }

/** Zerlegt eine Argumentzeile und beachtet dabei Anführungszeichen. */
export function splitArgs(line: string): string[] {
  return [...line.matchAll(/(?:[^\s"]+|"[^"]*")+/g)].map((m) => m[0].replaceAll('"', ''));
}

export function gcArgs(gc: Profile['gc'], javaMajor: number): string[] {
  if (gc === 'g1') return ['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=50', '-XX:G1HeapRegionSize=16M'];
  if (gc === 'zgc' && javaMajor >= 21) return javaMajor >= 24 ? ['-XX:+UseZGC'] : ['-XX:+UseZGC', '-XX:+ZGenerational'];
  return [];
}

export function buildArguments(inst: Installation, profile: Profile, gameDir: string, id: LaunchIdentity): string[] {
  const v = inst.version;
  const vars: Record<string, string> = {
    auth_player_name: id.name,
    auth_uuid: id.uuid,
    auth_access_token: id.accessToken,
    auth_session: `token:${id.accessToken}:${id.uuid}`,
    auth_xuid: '',
    clientid: id.clientId,
    user_type: 'msa',
    user_properties: '{}',
    version_name: v.id,
    version_type: 'Nachtfalk',
    game_directory: gameDir,
    assets_root: inst.assetsDir,
    game_assets: inst.gameAssets,
    assets_index_name: v.assetIndex?.id ?? v.assets ?? 'legacy',
    natives_directory: inst.nativesDir,
    launcher_name: 'nachtfalk',
    launcher_version: '1.1.0',
    classpath: inst.classpath.join(delimiter),
    classpath_separator: delimiter,
    library_directory: dataPath('libraries'),
    resolution_width: String(profile.width),
    resolution_height: String(profile.height),
  };
  const fill = (s: string): string => s.replace(/\$\{(\w+)\}/g, (all, key: string) => vars[key] ?? all);
  const expand = (args: Argument[]): string[] => args.flatMap((a) => {
    if (typeof a === 'string') return [fill(a)];
    if (!rulesAllow(a.rules, { has_custom_resolution: true })) return [];
    return (Array.isArray(a.value) ? a.value : [a.value]).map(fill);
  });

  const jvm = v.arguments?.jvm?.length
    ? expand(v.arguments.jvm)
    : [`-Djava.library.path=${inst.nativesDir}`, '-cp', vars['classpath']!];
  const game = v.minecraftArguments
    ? [...v.minecraftArguments.split(' ').map(fill), '--width', String(profile.width), '--height', String(profile.height)]
    : expand(v.arguments?.game ?? []);
  const logging = v.logging?.client && inst.loggingFile
    ? [v.logging.client.argument.replace('${path}', inst.loggingFile)] : [];

  return [
    `-Xmx${profile.memoryMb}M`,
    `-Xms${Math.min(1024, profile.memoryMb)}M`,
    ...gcArgs(profile.gc, v.javaVersion?.majorVersion ?? 8),
    ...splitArgs(profile.jvmArgs),
    ...logging,
    ...jvm,
    v.mainClass,
    ...game,
  ];
}

export async function fetchDataUrl(url: string, mime: string): Promise<string> {
  const buffer = Buffer.from(await (await request(url)).arrayBuffer());
  return `data:${mime};base64,${buffer.toString('base64')}`;
}
