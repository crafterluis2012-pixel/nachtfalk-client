import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { unzipSync } from 'fflate';
import type { ContentKind, InstalledContent, ModrinthHit, Profile } from '../shared/types';
import { downloadAll, getJson } from './net';
import { instanceDir, readJson, safeName, writeJson } from './store';

const API = 'https://api.modrinth.com/v2';
const FOLDER: Record<ContentKind, string> = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };
const EXTENSION: Record<ContentKind, string> = { mod: '.jar', resourcepack: '.zip', shader: '.zip' };
export const CLIENT_MOD = 'nachtfalk-client.jar';
export const FABRIC_API = 'fabric-api';
/** Frei lizenzierte Leistungs-Mods, die sich gut miteinander vertragen. */
export const PERFORMANCE_MODS = ['sodium', 'lithium', 'ferrite-core', 'immediatelyfast', 'entityculling', 'dynamic-fps'];

type Index = Record<string, { projectId: string; name: string; version: string }>;
interface ModrinthVersion {
  id: string; project_id: string; version_number: string; version_type: string;
  dependencies: { project_id: string | null; version_id: string | null; dependency_type: string }[];
  files: { url: string; filename: string; primary: boolean; size: number; hashes: { sha512: string } }[];
}

const folder = (profileId: string, kind: ContentKind): string => join(instanceDir(profileId), FOLDER[kind]);
const indexFile = (profileId: string): string => join(instanceDir(profileId), 'nachtfalk-content.json');
const cleanFile = (file: string): string => file.replace(/\.disabled$/, '');

/** Liest Name, Version und Beschreibung direkt aus der Mod-Datei. */
export function readModInfo(file: string): { id?: string; name?: string; version?: string; description?: string } {
  try {
    const entry = unzipSync(readFileSync(file), { filter: (f) => f.name === 'fabric.mod.json' && f.originalSize < 1_000_000 })['fabric.mod.json'];
    if (!entry) return {};
    // Manche Mods enthalten rohe Zeilenumbrüche in Zeichenketten, was strenges JSON nicht erlaubt.
    const raw = JSON.parse(Buffer.from(entry).toString('utf8').replace(/[\r\n\t]+/g, ' ')) as Record<string, unknown>;
    const text = (key: string): string | undefined => typeof raw[key] === 'string' ? raw[key] : undefined;
    return { id: text('id'), name: text('name'), version: text('version'), description: text('description') };
  } catch {
    return {};
  }
}

export function listContent(profileId: string, kind: ContentKind): InstalledContent[] {
  const dir = folder(profileId, kind);
  if (!existsSync(dir)) return [];
  const index = readJson<Index>(indexFile(profileId), {});
  return readdirSync(dir)
    .filter((f) => cleanFile(f).toLowerCase().endsWith(EXTENSION[kind]))
    .map((file) => {
      const path = join(dir, file);
      const known = index[`${kind}/${cleanFile(file)}`];
      const info = kind === 'mod' ? readModInfo(path) : {};
      return {
        file, enabled: !file.endsWith('.disabled'), size: statSync(path).size,
        name: info.name ?? known?.name ?? cleanFile(file).slice(0, -4),
        version: info.version ?? known?.version ?? '',
        description: info.description ?? '',
        projectId: known?.projectId,
        builtin: cleanFile(file) === CLIENT_MOD || undefined,
      };
    })
    .sort((a, b) => Number(!!b.builtin) - Number(!!a.builtin) || a.name.localeCompare(b.name, 'de'));
}

export function toggleContent(profileId: string, kind: ContentKind, file: string, enabled: boolean): void {
  const dir = folder(profileId, kind);
  const from = safeName(file);
  const to = enabled ? cleanFile(from) : `${cleanFile(from)}.disabled`;
  if (from !== to) renameSync(join(dir, from), join(dir, to));
}

export function removeContent(profileId: string, kind: ContentKind, file: string): void {
  rmSync(join(folder(profileId, kind), safeName(file)));
  const index = readJson<Index>(indexFile(profileId), {});
  delete index[`${kind}/${cleanFile(file)}`];
  writeJson(indexFile(profileId), index);
}

export function addLocalFiles(profileId: string, kind: ContentKind, files: string[]): number {
  const dir = folder(profileId, kind);
  mkdirSync(dir, { recursive: true });
  const valid = files.filter((f) => extname(f).toLowerCase() === EXTENSION[kind]);
  for (const file of valid) copyFileSync(file, join(dir, safeName(basename(file))));
  return valid.length;
}

export async function searchModrinth(profile: Profile, kind: ContentKind, query: string, offset: number): Promise<{ hits: ModrinthHit[]; total: number }> {
  const facets = [[`project_type:${kind}`], [`versions:${profile.mcVersion}`]];
  if (kind === 'mod') facets.push(['categories:fabric']);
  const params = new URLSearchParams({
    query, offset: String(offset), limit: '20', index: query ? 'relevance' : 'downloads', facets: JSON.stringify(facets),
  });
  type Hit = { project_id: string; slug: string; title: string; description: string; icon_url?: string; downloads: number; author: string };
  const res = await getJson<{ hits: Hit[]; total_hits: number }>(`${API}/search?${params}`);
  return {
    total: res.total_hits,
    hits: res.hits.map((h) => ({
      id: h.project_id, slug: h.slug, title: h.title, description: h.description,
      icon: h.icon_url || undefined, downloads: h.downloads, author: h.author,
    })),
  };
}

async function findVersion(profile: Profile, kind: ContentKind, project: string): Promise<ModrinthVersion | undefined> {
  const params = new URLSearchParams({ game_versions: JSON.stringify([profile.mcVersion]) });
  if (kind === 'mod') params.set('loaders', '["fabric"]');
  const list = await getJson<ModrinthVersion[]>(`${API}/project/${encodeURIComponent(project)}/version?${params}`);
  return list.find((v) => v.version_type === 'release') ?? list[0];
}

/** Installiert ein Projekt samt Pflicht-Abhängigkeiten. Gibt die Namen der neu geladenen Dateien zurück. */
export async function installProject(profile: Profile, kind: ContentKind, projectId: string, signal?: AbortSignal): Promise<string[]> {
  if (kind === 'mod' && profile.loader !== 'fabric') throw new Error('Mods brauchen ein Profil mit Fabric.');
  const index = readJson<Index>(indexFile(profile.id), {});
  const dir = folder(profile.id, kind);
  const queue: { project: string; version?: ModrinthVersion }[] = [{ project: projectId }];
  const seen = new Set<string>();
  const added: string[] = [];
  while (queue.length) {
    const { project } = queue.shift()!;
    const version = await findVersion(profile, kind, project);
    if (!version) {
      if (project === projectId) throw new Error(`Dafür gibt es keine Version für Minecraft ${profile.mcVersion}.`);
      throw new Error(`Eine benötigte Abhängigkeit gibt es nicht für Minecraft ${profile.mcVersion}.`);
    }
    if (seen.has(version.project_id)) continue;
    seen.add(version.project_id);
    for (const dep of version.dependencies) {
      if (dep.dependency_type === 'required' && dep.project_id && !seen.has(dep.project_id)) queue.push({ project: dep.project_id });
    }
    const file = version.files.find((f) => f.primary) ?? version.files[0];
    if (!file) continue;
    const name = safeName(file.filename);
    const key = `${kind}/${name}`;
    const old = Object.entries(index).filter(([k, v]) => k.startsWith(`${kind}/`) && v.projectId === version.project_id);
    const present = existsSync(join(dir, name)) || existsSync(join(dir, `${name}.disabled`));
    if (!present) {
      if (new URL(file.url).protocol !== 'https:') throw new Error('Unsichere Download-Adresse abgelehnt.');
      await downloadAll([{ url: file.url, path: join(dir, name), size: file.size, hash: { algorithm: 'sha512', value: file.hashes.sha512 } }], { signal });
      added.push(name);
    }
    for (const [k] of old) {
      if (k === key) continue;
      const previous = k.slice(kind.length + 1);
      rmSync(join(dir, previous), { force: true });
      rmSync(join(dir, `${previous}.disabled`), { force: true });
      delete index[k];
    }
    index[key] = { projectId: version.project_id, name: name.slice(0, -4), version: version.version_number };
    writeJson(indexFile(profile.id), index);
  }
  return added;
}

export async function installPerformancePack(profile: Profile): Promise<{ installed: string[]; missing: string[] }> {
  if (profile.loader !== 'fabric') throw new Error('Das Leistungspaket braucht ein Profil mit Fabric.');
  const installed: string[] = [], missing: string[] = [];
  for (const slug of PERFORMANCE_MODS) {
    if (!(await findVersion(profile, 'mod', slug))) { missing.push(slug); continue; }
    try {
      await installProject(profile, 'mod', slug);
      installed.push(slug);
    } catch { missing.push(slug); }
  }
  return { installed, missing };
}

/** Legt die eigene Ingame-Mod samt Fabric API ins Profil, sofern sie zur Minecraft-Version passt. */
export async function ensureClientMod(profile: Profile, resources: string, signal?: AbortSignal): Promise<boolean> {
  const jar = join(resources, 'mods', CLIENT_MOD);
  const target = join(folder(profile.id, 'mod'), CLIENT_MOD);
  const supported = readJson<{ minecraft: string[] }>(join(resources, 'mods', 'mod.json'), { minecraft: [] }).minecraft;
  if (profile.loader !== 'fabric' || !existsSync(jar) || !supported.includes(profile.mcVersion)) {
    // Eine unpassende Mod würde den Start verhindern.
    rmSync(target, { force: true });
    return false;
  }
  mkdirSync(folder(profile.id, 'mod'), { recursive: true });
  if (existsSync(`${target}.disabled`)) return false;
  copyFileSync(jar, target);
  const hasApi = listContent(profile.id, 'mod').some((m) => m.enabled && readModInfo(join(folder(profile.id, 'mod'), m.file)).id === FABRIC_API);
  if (!hasApi) await installProject(profile, 'mod', FABRIC_API, signal);
  return true;
}
