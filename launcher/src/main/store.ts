import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

let root = '';
/** Legt das Datenverzeichnis fest. Muss vor jedem Zugriff aufgerufen werden. */
export function setDataRoot(dir: string): void {
  root = dir;
  mkdirSync(dir, { recursive: true });
}
export const dataPath = (...parts: string[]): string => join(root, ...parts);
export const instanceDir = (profileId: string): string => dataPath('instances', safeName(profileId));

/** Lässt nur reine Dateinamen durch, damit niemand per "../" aus einem Ordner ausbricht. */
export function safeName(name: string): string {
  if (!name || name !== basename(name) || /[\\/:*?"<>|\0]/.test(name) || name === '.' || name === '..') {
    throw new Error(`Ungültiger Dateiname: ${name}`);
  }
  return name;
}

export function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch {
    // Beschädigte Datei sichern statt überschreiben.
    try { renameSync(file, `${file}.defekt-${Date.now()}`); } catch { /* Datei gesperrt */ }
    return fallback;
  }
}

/** Schreibt erst in eine Nebendatei und benennt dann um, damit ein Absturz keine halbe Datei hinterlässt. */
export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  renameSync(tmp, file);
}

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Ergänzt fehlende Felder aus den Vorgaben; Werte mit falschem Typ werden verworfen. */
export function withDefaults<T>(defaults: T, value: unknown): T {
  if (!isPlain(defaults) || !isPlain(value)) {
    return (value !== undefined && typeof value === typeof defaults ? value : defaults) as T;
  }
  const out: Plain = { ...value };
  for (const [key, def] of Object.entries(defaults)) out[key] = withDefaults(def, value[key]);
  return out as T;
}
