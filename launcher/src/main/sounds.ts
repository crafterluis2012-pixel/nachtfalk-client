import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { basename, extname } from 'node:path';
import type { Sound, SoundLibrary } from '../shared/types';
import { dataPath, readJson, safeName, writeJson } from './store';

export const SOUND_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.webm': 'audio/webm',
};
// Sounds werden zum Abspielen ganz entpackt; sehr lange Dateien würden viel Arbeitsspeicher belegen.
const MAX_BYTES = 20 * 1024 * 1024;

/** Verwaltet die Sound-Bibliothek. Importierte Dateien werden kopiert, Originale bleiben unberührt. */
export class Sounds {
  private data: SoundLibrary;
  constructor(private onChange: () => void) {
    this.data = readJson<SoundLibrary>(dataPath('sounds.json'), { sounds: [], categories: ['Allgemein'] });
  }
  get library(): SoundLibrary { return this.data; }
  find(id: string): Sound | undefined { return this.data.sounds.find((s) => s.id === id); }
  path(sound: Sound): string { return dataPath('sounds', safeName(sound.file)); }

  import(files: string[], category: string): SoundLibrary {
    mkdirSync(dataPath('sounds'), { recursive: true });
    const errors: string[] = [];
    for (const source of files) {
      const ext = extname(source).toLowerCase();
      if (!SOUND_TYPES[ext]) { errors.push(`${basename(source)}: Format wird nicht unterstützt`); continue; }
      if (statSync(source).size > MAX_BYTES) { errors.push(`${basename(source)}: größer als 20 MB`); continue; }
      const id = randomUUID();
      copyFileSync(source, dataPath('sounds', `${id}${ext}`));
      this.data.sounds.push({
        id, file: `${id}${ext}`, name: basename(source, extname(source)).slice(0, 60),
        category: this.category(category), volume: 1, hotkey: '', addedAt: Date.now(),
      });
    }
    this.save();
    if (errors.length) throw new Error(errors.join('\n'));
    return this.data;
  }

  update(next: Sound): SoundLibrary {
    const sound = this.find(next.id);
    if (!sound) throw new Error('Diesen Sound gibt es nicht mehr.');
    if (next.hotkey) {
      const other = this.data.sounds.find((s) => s.id !== next.id && s.hotkey === next.hotkey);
      if (other) throw new Error(`Das Tastenkürzel gehört schon zu „${other.name}“.`);
    }
    sound.name = next.name.trim().slice(0, 60) || sound.name;
    sound.category = this.category(next.category);
    sound.volume = Math.min(1, Math.max(0, Number(next.volume) || 0));
    sound.hotkey = next.hotkey;
    this.save();
    return this.data;
  }

  remove(id: string): SoundLibrary {
    const sound = this.find(id);
    if (sound) {
      rmSync(this.path(sound), { force: true });
      this.data.sounds = this.data.sounds.filter((s) => s.id !== id);
      this.save();
    }
    return this.data;
  }

  /** Sounds aus gelöschten Kategorien wandern in die erste verbleibende. */
  setCategories(names: string[]): SoundLibrary {
    const clean = [...new Set(names.map((n) => n.trim().slice(0, 30)).filter(Boolean))];
    this.data.categories = clean.length ? clean : ['Allgemein'];
    for (const s of this.data.sounds) s.category = this.category(s.category);
    this.save();
    return this.data;
  }

  private category(name: string): string { return this.data.categories.includes(name) ? name : this.data.categories[0]!; }
  private save(): void { writeJson(dataPath('sounds.json'), this.data); this.onChange(); }
}
