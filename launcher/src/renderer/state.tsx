import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SoundPlayer } from './player';
import type { AccountInfo, Api, AppInfo, Events, GameState, Notice, Profile, Settings, SoundLibrary, SpotifyState } from '../shared/types';

declare global {
  interface Window {
    nachtfalk: {
      invoke(channel: string, ...args: unknown[]): Promise<unknown>;
      on(channel: string, listener: (payload: unknown) => void): () => void;
    };
  }
}

export const call = <K extends keyof Api>(channel: K, ...args: Parameters<Api[K]>): Promise<ReturnType<Api[K]>> =>
  window.nachtfalk.invoke(channel, ...args) as Promise<ReturnType<Api[K]>>;
export const listen = <K extends keyof Events>(channel: K, fn: (payload: Events[K]) => void): (() => void) =>
  window.nachtfalk.on(channel, fn as (payload: unknown) => void);

export type Page = 'home' | 'profiles' | 'mods' | 'soundboard' | 'spotify' | 'browser' | 'creators' | 'settings';
export interface Toast extends Notice { id: number }

interface Store {
  page: Page;
  go: (page: Page, section?: string) => void;
  section: string;
  info: AppInfo;
  settings: Settings;
  change: (patch: (draft: Settings) => void) => void;
  accounts: AccountInfo[];
  setAccounts: (list: AccountInfo[]) => void;
  account?: AccountInfo;
  profiles: Profile[];
  setProfiles: (list: Profile[]) => void;
  activeProfile: Profile;
  activate: (id: string) => void;
  game: GameState;
  spotify: SpotifyState;
  library: SoundLibrary;
  setLibrary: (library: SoundLibrary) => void;
  playing: ReadonlySet<string>;
  playSound: (id: string) => void;
  stopSounds: () => void;
  toasts: Toast[];
  toast: (notice: Notice) => void;
  dismiss: (id: number) => void;
  /** Führt eine Aktion aus und zeigt Fehler als Meldung. Liefert undefined, wenn etwas schiefging. */
  attempt: <T>(work: Promise<T>) => Promise<T | undefined>;
  /** Zahl offener Dialoge; solange > 0, wird der eingebettete Browser ausgeblendet. */
  overlays: number;
  setOverlays: (update: (n: number) => number) => void;
}

const Context = createContext<Store | null>(null);
export const useStore = (): Store => useContext(Context)!;

export function StoreProvider({ children, fallback }: { children: ReactNode; fallback: (error?: string) => ReactNode }): ReactNode {
  const [page, setPage] = useState<Page>('home');
  const [section, setSection] = useState('design');
  const [info, setInfo] = useState<AppInfo>();
  const [settings, setSettings] = useState<Settings>();
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState('');
  const [game, setGame] = useState<GameState>({ status: 'idle' });
  const [spotify, setSpotify] = useState<SpotifyState>({ configured: false, connected: false, canControl: null });
  const [library, setLibrary] = useState<SoundLibrary>({ sounds: [], categories: ['Allgemein'] });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [playing, setPlaying] = useState<ReadonlySet<string>>(new Set());
  const [overlays, setOverlays] = useState(0);
  const [error, setError] = useState<string>();
  const nextToast = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const toast = useCallback((notice: Notice) => {
    const id = nextToast.current++;
    setToasts((list) => [...list.slice(-3), { ...notice, id }]);
    setTimeout(() => dismiss(id), notice.kind === 'error' ? 9000 : 5000);
  }, [dismiss]);
  const attempt = useCallback(async <T,>(work: Promise<T>): Promise<T | undefined> => {
    try { return await work; } catch (e) {
      toast({ kind: 'error', title: 'Das hat nicht geklappt', text: e instanceof Error ? e.message : String(e) });
      return undefined;
    }
  }, [toast]);

  useEffect(() => {
    const off = [
      listen('game:state', setGame), listen('spotify:state', setSpotify), listen('accounts:changed', setAccounts),
      listen('profiles:changed', setProfiles), listen('notice', toast), listen('navigate', (p) => setPage(p as Page)),
    ];
    Promise.all([call('app:info'), call('settings:get'), call('accounts:list'), call('profiles:list'), call('game:state'), call('spotify:state'), call('sounds:get')])
      .then(([i, s, a, p, g, sp, l]) => {
        setInfo(i); setAccounts(a); setProfiles(p.profiles); setActiveId(p.activeId); setGame(g); setSpotify(sp); setLibrary(l); setSettings(s);
      }).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    return () => off.forEach((f) => f());
  }, [toast]);

  // Einstellungen sofort anzeigen, aber gebündelt speichern.
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const change = useCallback((patch: (draft: Settings) => void) => {
    const draft = structuredClone(settingsRef.current!);
    patch(draft);
    settingsRef.current = draft;
    setSettings(draft);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void attempt(call('settings:set', settingsRef.current!).then(async () => setInfo(await call('app:info'))));
    }, 250);
  }, [attempt]);

  // --- Wiedergabe der Sounds ---
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const playerRef = useRef<SoundPlayer>(undefined);
  playerRef.current ??= new SoundPlayer(setPlaying);
  const stop = useCallback((id?: string) => playerRef.current!.stop(id), []);
  const playSound = useCallback((id: string) => {
    const sound = libraryRef.current.sounds.find((s) => s.id === id);
    const config = settingsRef.current?.soundboard;
    if (!sound || !config) return;
    if (config.overlap) stop(id); else stop();
    const devices = [...new Set([config.outputDevice, config.secondDevice].filter(Boolean))];
    const missing = (): void => toast({ kind: 'error', title: 'Ausgabegerät nicht gefunden', text: 'Der Sound läuft über das Standardgerät. Prüfe die Soundboard-Einstellungen.' });
    playerRef.current!.play(id, config.volume * sound.volume, devices, missing)
      .catch(() => toast({ kind: 'error', title: `„${sound.name}“ lässt sich nicht abspielen` }));
  }, [stop, toast]);
  useEffect(() => {
    const off = [listen('soundboard:play', playSound), listen('soundboard:stop', () => stop())];
    return () => off.forEach((f) => f());
  }, [playSound, stop]);

  const go = useCallback((p: Page, s?: string) => { if (s) setSection(s); setPage(p); }, []);
  const activate = useCallback((id: string) => { setActiveId(id); void attempt(call('profiles:activate', id)); }, [attempt]);

  const value = useMemo<Store | null>(() => {
    const activeProfile = profiles.find((p) => p.id === activeId) ?? profiles[0];
    if (!info || !settings || !activeProfile) return null;
    return {
      page, go, section, info, settings, change, accounts, setAccounts, account: accounts.find((a) => a.active), profiles, setProfiles, activeProfile, activate,
      game, spotify, library, setLibrary, playing, playSound, stopSounds: () => stop(), toasts, toast, dismiss, attempt, overlays, setOverlays,
    };
  }, [page, go, section, info, settings, change, accounts, profiles, activeId, activate, game, spotify, library, playing, playSound, stop, toasts, toast, dismiss, attempt, overlays]);

  return value ? <Context.Provider value={value}>{children}</Context.Provider> : fallback(error);
}
