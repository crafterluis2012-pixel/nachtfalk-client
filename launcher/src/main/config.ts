import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { totalmem } from 'node:os';
import { join } from 'node:path';
import { HUD_IDS, type HudConfig, type HudElement, type HudId, type Loader, type Profile, type Settings } from '../shared/types';
import { dataPath, instanceDir, readJson, withDefaults, writeJson } from './store';

export const DEFAULT_SETTINGS: Settings = {
  design: { accent: '#f2a93b', background: 'dusk', animations: true, compact: false },
  audio: { uiSounds: false, uiVolume: 0.4 },
  soundboard: { volume: 0.8, outputDevice: 'default', secondDevice: '', overlap: true, globalHotkeys: true, stopHotkey: '' },
  browser: { homepage: 'https://www.google.com/', searchEngine: 'google', clearOnExit: false, restoreTabs: true, allowNotifications: false },
  minecraft: { onLaunch: 'minimize', showSnapshots: false },
  performance: { highPriority: false, downloadConcurrency: 12 },
  notifications: { system: true, game: true, downloads: true, spotify: false },
  spotifyClientId: '',
  microsoftClientId: '',
  backendUrl: '',
};

const HUD_POSITIONS: Record<HudId, [boolean, number, number]> = {
  fps: [true, 0.01, 0.02], ping: [true, 0.01, 0.07], coords: [true, 0.01, 0.12], clock: [false, 0.92, 0.07],
  cps: [false, 0.01, 0.17], keystrokes: [false, 0.01, 0.72], server: [false, 0.01, 0.22], spotify: [true, 0.78, 0.02],
};
export const DEFAULT_HUD: HudConfig = {
  scale: 1, background: true, textShadow: true, accent: '#f2a93b', customMenu: true,
  elements: Object.fromEntries(HUD_IDS.map((id) => {
    const [enabled, x, y] = HUD_POSITIONS[id];
    return [id, { enabled, x, y } satisfies HudElement];
  })) as Record<HudId, HudElement>,
};

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
const isHttp = (url: string): boolean => /^https?:\/\//i.test(url);
const isHex = (c: string): boolean => /^#[0-9a-f]{6}$/i.test(c);

/** Bringt Einstellungen in einen gültigen Zustand, egal woher sie kommen. */
export function cleanSettings(raw: unknown): Settings {
  const s = withDefaults(DEFAULT_SETTINGS, raw);
  if (!isHex(s.design.accent)) s.design.accent = DEFAULT_SETTINGS.design.accent;
  if (!['dusk', 'forest', 'ember', 'plain', 'image'].includes(s.design.background)) s.design.background = 'dusk';
  s.audio.uiVolume = clamp(s.audio.uiVolume, 0, 1);
  s.soundboard.volume = clamp(s.soundboard.volume, 0, 1);
  s.performance.downloadConcurrency = Math.round(clamp(s.performance.downloadConcurrency, 1, 32));
  if (!['google', 'duckduckgo', 'bing'].includes(s.browser.searchEngine)) s.browser.searchEngine = 'google';
  if (!isHttp(s.browser.homepage)) s.browser.homepage = DEFAULT_SETTINGS.browser.homepage;
  s.spotifyClientId = s.spotifyClientId.trim();
  s.microsoftClientId = s.microsoftClientId.trim();
  s.backendUrl = s.backendUrl.trim().replace(/\/+$/, '');
  return s;
}

export class SettingsStore {
  value: Settings;
  constructor() { this.value = cleanSettings(readJson(dataPath('settings.json'), {})); }
  set(raw: unknown): Settings {
    this.value = cleanSettings(raw);
    writeJson(dataPath('settings.json'), this.value);
    return this.value;
  }
}

export const totalMemoryMb = (): number => Math.floor(totalmem() / 1048576);

export function newProfile(name: string, mcVersion: string, loader: Loader): Profile {
  return {
    id: randomUUID(), name, color: '#f2a93b', mcVersion, loader,
    memoryMb: clamp(Math.floor(totalMemoryMb() / 4 / 512) * 512, 2048, 6144),
    jvmArgs: '', gc: 'auto', width: 1280, height: 720,
    options: { manage: false, maxFps: 260, renderDistance: 12, simulationDistance: 10, vsync: false, fullscreen: false },
    hud: structuredClone(DEFAULT_HUD), createdAt: Date.now(),
  };
}

export function cleanProfile(raw: unknown): Profile {
  const p = withDefaults(newProfile('Profil', '', 'fabric'), raw);
  p.name = p.name.trim().slice(0, 40) || 'Profil';
  if (p.loader !== 'vanilla') p.loader = 'fabric';
  if (!['auto', 'g1', 'zgc'].includes(p.gc)) p.gc = 'auto';
  p.memoryMb = Math.round(clamp(p.memoryMb, 1024, Math.max(2048, totalMemoryMb() - 1024)));
  p.width = Math.round(clamp(p.width, 640, 7680));
  p.height = Math.round(clamp(p.height, 480, 4320));
  p.options.maxFps = Math.round(clamp(p.options.maxFps, 10, 260) / 10) * 10;
  p.options.renderDistance = Math.round(clamp(p.options.renderDistance, 2, 32));
  p.options.simulationDistance = Math.round(clamp(p.options.simulationDistance, 5, 32));
  p.hud = cleanHud(p.hud);
  return p;
}

export function cleanHud(raw: unknown): HudConfig {
  const hud = withDefaults(DEFAULT_HUD, raw);
  hud.scale = clamp(hud.scale, 0.5, 2.5);
  if (!isHex(hud.accent)) hud.accent = DEFAULT_HUD.accent;
  for (const id of HUD_IDS) {
    hud.elements[id].x = clamp(hud.elements[id].x, 0, 1);
    hud.elements[id].y = clamp(hud.elements[id].y, 0, 1);
  }
  return hud;
}

const hudFile = (profileId: string): string => join(instanceDir(profileId), 'config', 'nachtfalk.json');
/** Schreibt das HUD in die Datei, die die Ingame-Mod liest. */
export function writeHud(profile: Profile): void { writeJson(hudFile(profile.id), { ...profile.hud, editedInGame: false }); }

export class ProfileStore {
  private data: { activeId: string; profiles: Profile[] };
  constructor() {
    this.data = readJson(dataPath('profiles.json'), { activeId: '', profiles: [] });
    this.data.profiles = this.data.profiles.map(cleanProfile);
  }
  get all(): Profile[] { return this.data.profiles; }
  get activeId(): string { return this.get(this.data.activeId)?.id ?? this.data.profiles[0]?.id ?? ''; }
  get(id: string): Profile | undefined { return this.data.profiles.find((p) => p.id === id); }
  require(id: string): Profile {
    const profile = this.get(id);
    if (!profile) throw new Error('Dieses Profil gibt es nicht mehr.');
    return profile;
  }
  activate(id: string): void { this.data.activeId = this.require(id).id; this.save(); }
  create(name: string, mcVersion: string, loader: Loader): Profile {
    const profile = cleanProfile(newProfile(name, mcVersion, loader));
    this.data.profiles.push(profile);
    this.data.activeId = profile.id;
    mkdirSync(instanceDir(profile.id), { recursive: true });
    writeHud(profile);
    this.save();
    return profile;
  }
  update(raw: Profile): Profile[] {
    const index = this.data.profiles.findIndex((p) => p.id === raw.id);
    if (index < 0) throw new Error('Dieses Profil gibt es nicht mehr.');
    this.data.profiles[index] = cleanProfile(raw);
    writeHud(this.data.profiles[index]);
    this.save();
    return this.all;
  }
  duplicate(id: string): Profile {
    const source = this.require(id);
    const copy = this.create(`${source.name} (Kopie)`, source.mcVersion, source.loader);
    // Welten bleiben beim Original; kopiert werden Mods, Pakete und Einstellungen.
    for (const part of ['mods', 'resourcepacks', 'shaderpacks', 'config', 'options.txt', 'nachtfalk-content.json']) {
      const from = join(instanceDir(id), part);
      if (existsSync(from)) cpSync(from, join(instanceDir(copy.id), part), { recursive: true });
    }
    this.update({ ...structuredClone(source), id: copy.id, name: copy.name, createdAt: copy.createdAt, lastPlayed: undefined });
    return this.require(copy.id);
  }
  delete(id: string): Profile[] {
    if (this.data.profiles.length <= 1) throw new Error('Das letzte Profil kann nicht gelöscht werden.');
    this.require(id);
    this.data.profiles = this.data.profiles.filter((p) => p.id !== id);
    this.save();
    rmSync(instanceDir(id), { recursive: true, force: true });
    return this.all;
  }
  touch(id: string): void { this.require(id).lastPlayed = Date.now(); this.save(); }
  /** Übernimmt HUD-Änderungen, die im Spiel gemacht wurden. Gibt true zurück, wenn sich etwas geändert hat. */
  importHud(id: string): boolean {
    const file = hudFile(id);
    if (!existsSync(file) || statSync(file).size > 100_000) return false;
    const raw = readJson<Record<string, unknown>>(file, {});
    if (raw['editedInGame'] !== true) return false;
    const profile = this.require(id);
    profile.hud = cleanHud(raw);
    writeHud(profile);
    this.save();
    return true;
  }
  save(): void { writeJson(dataPath('profiles.json'), this.data); }
}
