import { randomUUID } from 'node:crypto';
import type { Creator, CreatorResult, CreatorState } from '../shared/types';
import { getJson, HttpError } from './net';
import { dataPath, readJson, writeJson } from './store';

interface Saved extends CreatorState { clientId: string }

export class Creators {
  private data: Saved;
  constructor(private baseUrl: () => string, private listUrl: () => string) {
    // Die Client-ID ist eine reine Zufallszahl ohne Bezug zum Konto. Sie verhindert nur Doppelzählungen.
    this.data = readJson<Saved>(dataPath('creators.json'), { clientId: randomUUID() });
    this.save();
  }
  get state(): CreatorState { return { code: this.data.code, creator: this.data.creator }; }

  /** Ohne Creator-Server gilt die feste Liste auf der Website. Codes funktionieren dann, werden aber nicht gezählt. */
  list(): Promise<Creator[]> { return this.baseUrl() ? this.call<Creator[]>('/api/creators') : this.get<Creator[]>(this.listUrl()); }

  async redeem(input: string): Promise<CreatorResult> {
    const code = input.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return { valid: false, reason: 'Ein Creator-Code hat 3 bis 20 Zeichen: Buchstaben, Ziffern, - und _.' };
    const result = this.baseUrl()
      ? await this.call<CreatorResult>('/api/codes/redeem', { code, clientId: this.data.clientId })
      : await this.findInList(code);
    if (result.valid) {
      this.data = { clientId: this.data.clientId, code: result.creator.code, creator: result.creator };
      this.save();
    }
    return result;
  }

  async clear(): Promise<void> {
    if (this.baseUrl()) await this.call('/api/codes/release', { clientId: this.data.clientId });
    this.data = { clientId: this.data.clientId };
    this.save();
  }

  /** Welche Spieler tragen ein Symbol? Das eigene kennt der Launcher selbst, fremde nur der Creator-Server. */
  async badges(self: string, players: string[]): Promise<Record<string, string>> {
    const others = this.baseUrl()
      ? await this.call<{ badges: Record<string, string> }>('/api/badges', { clientId: this.data.clientId, self, players }).then((r) => r.badges, () => ({}))
      : {};
    return { ...others, ...(this.data.code && { [self]: this.data.code }) };
  }

  private async findInList(code: string): Promise<CreatorResult> {
    const creator = (await this.list()).find((c) => c.code === code);
    return creator ? { valid: true, creator } : { valid: false, reason: 'Diesen Code gibt es nicht.' };
  }

  private call<T>(path: string, body?: unknown): Promise<T> { return this.get<T>(this.baseUrl() + path, body); }

  private async get<T>(address: string, body?: unknown): Promise<T> {
    if (!address) throw new Error('Es ist kein Creator-Server eingetragen.');
    const url = new URL(address);
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Der Creator-Server muss über https erreichbar sein.');
    try {
      return await getJson<T>(address, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    } catch (error) {
      if (error instanceof HttpError) throw new Error(error.status === 429 ? 'Zu viele Versuche. Warte eine Minute.' : `Der Creator-Server meldet einen Fehler (${error.status}).`);
      throw new Error('Der Creator-Server ist nicht erreichbar.');
    }
  }
  private save(): void { writeJson(dataPath('creators.json'), this.data); }
}
