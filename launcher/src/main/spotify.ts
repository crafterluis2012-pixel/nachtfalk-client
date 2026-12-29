import type { SpotifyPlaylist, SpotifyState, SpotifyTrack } from '../shared/types';
import type { SecretBox } from './accounts';
import { HttpError, request } from './net';
import { authorize, tokenRequest, type TokenSet } from './oauth';
import { dataPath, readJson, writeJson } from './store';

const API = 'https://api.spotify.com/v1';
const TOKEN = 'https://accounts.spotify.com/api/token';
/** Diese Adresse muss im Spotify-Dashboard eingetragen sein. Der Port darf bei PKCE abweichen. */
export const SPOTIFY_REDIRECT_PORT = 43821;
const SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'playlist-read-private', 'playlist-read-collaborative'];

interface Image { url: string; width?: number }
interface RawPlayback {
  is_playing: boolean; progress_ms: number | null; device?: { volume_percent: number | null };
  item: null | {
    name: string; duration_ms: number; external_urls?: { spotify?: string };
    artists?: { name: string }[]; album?: { name: string; images: Image[] };
    show?: { name: string; images: Image[] }; images?: Image[];
  };
}

const image = (list: Image[] | null | undefined): string | undefined => (list?.find((i) => (i.width ?? 0) <= 320) ?? list?.[0])?.url;

/** Übersetzt die Spotify-Antwort; Podcasts haben statt Album und Künstlern eine Sendung. */
export function toTrack(raw: RawPlayback | null): SpotifyTrack | undefined {
  const item = raw?.item;
  if (!raw || !item) return undefined;
  return {
    title: item.name,
    artist: item.artists?.map((a) => a.name).join(', ') ?? item.show?.name ?? '',
    album: item.album?.name ?? item.show?.name ?? '',
    cover: image(item.album?.images ?? item.images ?? item.show?.images),
    url: item.external_urls?.spotify,
    durationMs: item.duration_ms, progressMs: raw.progress_ms ?? 0, playing: raw.is_playing,
  };
}

/** Macht aus einem API-Fehler eine Meldung, mit der man etwas anfangen kann. */
export function explain(error: unknown): { message: string; premium: boolean } {
  if (error instanceof HttpError) {
    const reason = error.json<{ error?: { reason?: string } }>()?.error?.reason;
    if (error.status === 403 && reason === 'PREMIUM_REQUIRED') return { premium: true, message: 'Spotify erlaubt die Steuerung nur mit Premium. Titelanzeige und Playlists funktionieren weiter.' };
    if (error.status === 403) return { premium: false, message: 'Spotify hat den Zugriff abgelehnt. Bei privaten Apps muss dein Konto im Dashboard unter „User Management“ stehen, und der App-Besitzer braucht Premium.' };
    if (error.status === 404) return { premium: false, message: 'Kein aktives Gerät. Öffne Spotify auf dem PC oder Handy und spiele kurz etwas ab.' };
    if (error.status === 429) return { premium: false, message: reason === 'QUOTA_EXCEEDED' ? 'Das Spotify-Kontingent deiner App ist aufgebraucht. Versuche es später erneut.' : 'Zu viele Anfragen an Spotify. Kurz warten.' };
  }
  return { premium: false, message: error instanceof Error ? error.message : 'Unbekannter Spotify-Fehler.' };
}

export class Spotify {
  state: SpotifyState;
  private access?: { token: string; expiresAt: number };
  private refresh?: string;
  private refreshing?: Promise<string>;
  private login?: AbortController;
  private timer?: NodeJS.Timeout;
  private pausedUntil = 0;
  private generation = 0;

  constructor(
    private box: SecretBox, private clientId: () => string, private openUrl: (url: string) => void | Promise<void>,
    private onState: (state: SpotifyState) => void, private onTrack: (track: SpotifyTrack) => void,
  ) {
    const saved = readJson<{ refresh?: string }>(dataPath('spotify.json'), {});
    if (saved.refresh && box.available()) { try { this.refresh = box.open(saved.refresh); } catch { /* neu anmelden */ } }
    this.state = { configured: !!clientId(), connected: !!this.refresh, canControl: null };
  }

  start(): void { if (this.refresh) void this.loadUser(); this.schedule(0); }
  stop(): void { clearTimeout(this.timer); this.login?.abort(); }
  configChanged(): void { this.set({ configured: !!this.clientId() }); }

  async signIn(): Promise<void> {
    if (!this.clientId()) throw new Error('Es ist noch keine Spotify-Client-ID eingetragen (Einstellungen → Account).');
    this.login?.abort();
    this.login = new AbortController();
    this.accept(await authorize({
      authorizeUrl: 'https://accounts.spotify.com/authorize', tokenUrl: TOKEN, clientId: this.clientId(), scope: SCOPES.join(' '),
      redirectHost: '127.0.0.1', redirectPath: '/callback', port: SPOTIFY_REDIRECT_PORT, openUrl: this.openUrl, signal: this.login.signal,
    }));
    this.set({ connected: true, canControl: null, error: undefined });
    await this.loadUser();
    this.schedule(0);
  }

  signOut(): void {
    this.generation++;
    this.access = undefined;
    this.refresh = undefined;
    writeJson(dataPath('spotify.json'), {});
    this.state = { configured: !!this.clientId(), connected: false, canControl: null };
    this.onState(this.state);
  }

  async control(action: 'play' | 'pause' | 'next' | 'previous'): Promise<void> {
    await this.command(action === 'play' || action === 'pause' ? 'PUT' : 'POST', `/me/player/${action}`);
    if (this.state.track && (action === 'play' || action === 'pause')) this.set({ track: { ...this.state.track, playing: action === 'play' } });
  }
  async volume(percent: number): Promise<void> {
    const value = Math.round(Math.min(100, Math.max(0, percent)));
    await this.command('PUT', `/me/player/volume?volume_percent=${value}`);
    this.set({ volume: value });
  }
  async playPlaylist(uri: string): Promise<void> {
    if (!/^spotify:playlist:[A-Za-z0-9]+$/.test(uri)) throw new Error('Ungültige Playlist.');
    await this.command('PUT', '/me/player/play', { context_uri: uri });
  }

  async playlists(): Promise<SpotifyPlaylist[]> {
    type Raw = { id: string; uri: string; name: string; images?: Image[] | null; owner?: { display_name?: string }; tracks?: { total: number }; items?: { total: number }; external_urls?: { spotify?: string } };
    const out: SpotifyPlaylist[] = [];
    try {
      for (let offset = 0; offset < 200; offset += 50) {
        const page = await this.call<{ items: (Raw | null)[]; next: string | null }>('GET', `/me/playlists?limit=50&offset=${offset}`);
        for (const p of page?.items ?? []) {
          if (p) out.push({ id: p.id, uri: p.uri, name: p.name, cover: image(p.images), owner: p.owner?.display_name ?? '', tracks: (p.items ?? p.tracks)?.total, url: p.external_urls?.spotify });
        }
        if (!page?.next) break;
      }
    } catch (error) { throw new Error(explain(error).message); }
    return out;
  }

  private async command(method: string, path: string, body?: unknown): Promise<void> {
    try {
      await this.call(method, path, body);
      this.set({ canControl: true, error: undefined });
      this.schedule(600);
    } catch (error) {
      const { message, premium } = explain(error);
      if (premium) this.set({ canControl: false });
      throw new Error(message);
    }
  }

  private async loadUser(): Promise<void> {
    try {
      const me = await this.call<{ display_name?: string; id: string; images?: Image[] }>('GET', '/me');
      if (me) this.set({ user: me.display_name ?? me.id, avatar: image(me.images), error: undefined });
    } catch (error) { this.set({ error: explain(error).message }); }
  }

  private schedule(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.poll(), ms);
  }

  private async poll(): Promise<void> {
    let delay = 15_000;
    if (this.refresh && Date.now() >= this.pausedUntil) {
      try {
        const track = toTrack(await this.call<RawPlayback>('GET', '/me/player?additional_types=track,episode', undefined, (raw) => {
          if (typeof raw?.device?.volume_percent === 'number') this.state.volume = raw.device.volume_percent;
        }));
        const changed = track && track.playing && track.title !== this.state.track?.title;
        this.set({ track, error: undefined });
        if (changed) this.onTrack(track);
        if (track?.playing) delay = Math.min(5000, Math.max(1000, track.durationMs - track.progressMs + 500));
      } catch (error) {
        this.set({ error: explain(error).message });
      }
    }
    this.schedule(Math.max(delay, this.pausedUntil - Date.now()));
  }

  private async token(force = false): Promise<string> {
    if (!force && this.access && this.access.expiresAt > Date.now()) return this.access.token;
    // Spotify tauscht den Refresh-Token bei jeder Nutzung aus: parallele Anfragen müssen sich eine Erneuerung teilen.
    this.refreshing ??= (async () => {
      if (!this.refresh) throw new Error('Nicht mit Spotify verbunden.');
      const generation = this.generation;
      try {
        const tokens = await tokenRequest(TOKEN, { client_id: this.clientId(), grant_type: 'refresh_token', refresh_token: this.refresh });
        if (generation !== this.generation) throw new Error('Nicht mit Spotify verbunden.');
        this.accept(tokens);
        return tokens.access_token;
      } catch (error) {
        if (error instanceof HttpError && error.status === 400) { this.signOut(); throw new Error('Die Spotify-Anmeldung ist abgelaufen. Bitte neu verbinden.'); }
        throw error;
      }
    })().finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  private async call<T>(method: string, path: string, body?: unknown, inspect?: (raw: T | null) => void): Promise<T | null> {
    const send = async (token: string): Promise<Response> => request(API + path, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let res: Response;
    try {
      res = await send(await this.token());
    } catch (error) {
      if (error instanceof HttpError && error.status === 429) this.pausedUntil = Date.now() + 30_000;
      if (!(error instanceof HttpError) || error.status !== 401) throw error;
      res = await send(await this.token(true));
    }
    const text = await res.text();
    let value: T | null = null;
    // Steuerbefehle antworten leer oder mit Nicht-JSON.
    if (text) { try { value = JSON.parse(text) as T; } catch { /* kein Inhalt */ } }
    inspect?.(value);
    return value;
  }

  private accept(tokens: TokenSet): void {
    this.access = { token: tokens.access_token, expiresAt: Date.now() + (tokens.expires_in - 60) * 1000 };
    if (tokens.refresh_token) {
      this.refresh = tokens.refresh_token;
      if (this.box.available()) writeJson(dataPath('spotify.json'), { refresh: this.box.seal(tokens.refresh_token) });
    }
  }
  private set(patch: Partial<SpotifyState>): void { this.state = { ...this.state, ...patch }; this.onState(this.state); }
}
