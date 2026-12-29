// Gemeinsame Typen für Hauptprozess, Preload und Oberfläche.

export type Loader = 'vanilla' | 'fabric';

export interface HudElement {
  enabled: boolean;
  /** Position als Anteil der Bildschirmgröße (0..1), damit sie bei jeder Auflösung passt. */
  x: number;
  y: number;
}

export const HUD_IDS = ['fps', 'ping', 'coords', 'clock', 'cps', 'keystrokes', 'server', 'spotify'] as const;
export type HudId = (typeof HUD_IDS)[number];

export interface HudConfig {
  scale: number;
  background: boolean;
  textShadow: boolean;
  /** RGB als #rrggbb */
  accent: string;
  customMenu: boolean;
  elements: Record<HudId, HudElement>;
}

export type GcPreset = 'auto' | 'g1' | 'zgc';

export interface GameOptions {
  /** false = options.txt des Spiels bleibt unangetastet */
  manage: boolean;
  maxFps: number;
  renderDistance: number;
  simulationDistance: number;
  vsync: boolean;
  fullscreen: boolean;
}

export interface Profile {
  id: string;
  name: string;
  color: string;
  mcVersion: string;
  loader: Loader;
  memoryMb: number;
  jvmArgs: string;
  gc: GcPreset;
  width: number;
  height: number;
  options: GameOptions;
  hud: HudConfig;
  createdAt: number;
  lastPlayed?: number;
}

export type SearchEngine = 'google' | 'duckduckgo' | 'bing';

export interface Settings {
  design: {
    accent: string;
    background: 'dusk' | 'forest' | 'ember' | 'plain' | 'image';
    backgroundImage?: string;
    logoImage?: string;
    animations: boolean;
    compact: boolean;
  };
  audio: { uiSounds: boolean; uiVolume: number };
  soundboard: {
    volume: number;
    outputDevice: string;
    /** Optionales zweites Gerät, z. B. ein virtuelles Kabel für den Voice-Chat. */
    secondDevice: string;
    overlap: boolean;
    globalHotkeys: boolean;
    stopHotkey: string;
  };
  browser: {
    homepage: string;
    searchEngine: SearchEngine;
    clearOnExit: boolean;
    restoreTabs: boolean;
    allowNotifications: boolean;
  };
  minecraft: { onLaunch: 'keep' | 'minimize' | 'hide'; showSnapshots: boolean };
  performance: { highPriority: boolean; downloadConcurrency: number };
  notifications: { system: boolean; game: boolean; downloads: boolean; spotify: boolean };
  spotifyClientId: string;
  microsoftClientId: string;
  backendUrl: string;
}

export interface Sound {
  id: string;
  name: string;
  category: string;
  file: string;
  volume: number;
  hotkey: string;
  addedAt: number;
}

export interface SoundLibrary { sounds: Sound[]; categories: string[] }

export interface AccountInfo {
  uuid: string;
  name: string;
  skin?: string;
  slim: boolean;
  capes: string[];
  active: boolean;
  /** true, wenn die gespeicherte Anmeldung abgelaufen ist und erneuert werden muss */
  needsLogin: boolean;
}

export interface VersionInfo { id: string; type: 'release' | 'snapshot'; releaseTime: string; fabric: boolean; installed: boolean }

export type ContentKind = 'mod' | 'resourcepack' | 'shader';

export interface InstalledContent {
  file: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  size: number;
  projectId?: string;
  builtin?: boolean;
}

export interface ModrinthHit {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon?: string;
  downloads: number;
  author: string;
}

export interface GameState {
  status: 'idle' | 'preparing' | 'running';
  profileId?: string;
  step?: string;
  progress?: number;
  startedAt?: number;
}

export interface SpotifyTrack {
  title: string;
  artist: string;
  album: string;
  cover?: string;
  url?: string;
  durationMs: number;
  progressMs: number;
  playing: boolean;
}

export interface SpotifyPlaylist { id: string; uri: string; name: string; cover?: string; tracks?: number; owner: string; url?: string }

export interface SpotifyState {
  configured: boolean;
  connected: boolean;
  user?: string;
  avatar?: string;
  track?: SpotifyTrack;
  /** null = noch unbekannt; Spotify verrät es erst beim ersten Steuerbefehl */
  canControl: boolean | null;
  volume?: number;
  error?: string;
}

export interface BrowserTab { id: number; title: string; url: string; loading: boolean; favicon?: string; canGoBack: boolean; canGoForward: boolean; error?: string }
export interface BrowserState { tabs: BrowserTab[]; activeId: number | null }

export interface Creator {
  code: string;
  name: string;
  bio: string;
  color: string;
  avatarUrl: string;
  links: { label: string; url: string }[];
  /** Fehlt, wenn die Liste ohne Creator-Server von der Website kommt. */
  supporters?: number;
}
export interface CreatorState { code?: string; creator?: Creator }
export type CreatorResult = { valid: true; creator: Creator } | { valid: false; reason: string };

export interface AppInfo {
  version: string;
  microsoftConfigured: boolean;
  officialLauncher: boolean;
  dataDir: string;
  totalMemoryMb: number;
}

/** automatic: Der Launcher installiert selbst. Sonst öffnet der Knopf die Download-Seite. */
export interface UpdateState { status: 'none' | 'available' | 'downloading' | 'restarting'; version?: string; automatic?: boolean; url?: string; progress?: number }

export interface Notice { kind: 'info' | 'success' | 'error'; title: string; text?: string }

/** Ereignisse, die der Hauptprozess an die Oberfläche schickt. */
export interface Events {
  'game:state': GameState;
  'game:log': string;
  'spotify:state': SpotifyState;
  'browser:state': BrowserState;
  'accounts:changed': AccountInfo[];
  'profiles:changed': Profile[];
  'soundboard:play': string;
  'soundboard:stop': null;
  'notice': Notice;
  'navigate': string;
  'update:state': UpdateState;
}

/** Aufrufe der Oberfläche. Jeder Schlüssel ist ein IPC-Kanal mit fester Signatur. */
export interface Api {
  'app:info': () => AppInfo;
  'update:state': () => UpdateState;
  'update:install': () => void;
  'app:openExternal': (url: string) => void;
  'app:openFolder': (what: 'data' | 'profile', profileId?: string) => void;
  'app:pickImage': (slot: 'background' | 'logo') => string | null;
  'window:control': (action: 'minimize' | 'maximize' | 'close') => void;
  'settings:get': () => Settings;
  'settings:set': (settings: Settings) => Settings;
  'accounts:list': () => AccountInfo[];
  'accounts:login': () => AccountInfo[];
  'accounts:cancelLogin': () => void;
  'accounts:select': (uuid: string) => AccountInfo[];
  'accounts:logout': (uuid: string) => AccountInfo[];
  'versions:list': () => VersionInfo[];
  'profiles:list': () => { profiles: Profile[]; activeId: string };
  'profiles:save': (profile: Profile) => Profile[];
  'profiles:create': (input: { name: string; mcVersion: string; loader: Loader }) => Profile;
  'profiles:duplicate': (id: string) => Profile;
  'profiles:delete': (id: string) => Profile[];
  'profiles:activate': (id: string) => void;
  'content:list': (profileId: string, kind: ContentKind) => InstalledContent[];
  'content:search': (profileId: string, kind: ContentKind, query: string, offset: number) => { hits: ModrinthHit[]; total: number };
  'content:install': (profileId: string, kind: ContentKind, projectId: string) => string[];
  'content:addFiles': (profileId: string, kind: ContentKind) => number;
  'content:toggle': (profileId: string, kind: ContentKind, file: string, enabled: boolean) => void;
  'content:remove': (profileId: string, kind: ContentKind, file: string) => void;
  'content:performancePack': (profileId: string) => { installed: string[]; missing: string[] };
  'game:state': () => GameState;
  'game:launch': (profileId: string) => void;
  'game:launchOfficial': (profileId: string) => void;
  'game:cancel': () => void;
  'game:logs': () => string[];
  'sounds:get': () => SoundLibrary;
  'sounds:import': (category: string) => SoundLibrary;
  'sounds:update': (sound: Sound) => SoundLibrary;
  'sounds:remove': (id: string) => SoundLibrary;
  'sounds:setCategories': (categories: string[]) => SoundLibrary;
  'spotify:state': () => SpotifyState;
  'spotify:login': () => void;
  'spotify:logout': () => void;
  'spotify:control': (action: 'play' | 'pause' | 'next' | 'previous') => void;
  'spotify:volume': (percent: number) => void;
  'spotify:playlists': () => SpotifyPlaylist[];
  'spotify:playPlaylist': (uri: string) => void;
  'browser:state': () => BrowserState;
  'browser:show': (bounds: { x: number; y: number; width: number; height: number } | null) => void;
  'browser:open': (input?: string) => void;
  'browser:navigate': (input: string) => void;
  'browser:action': (action: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'external') => void;
  'browser:select': (id: number) => void;
  'browser:close': (id: number) => void;
  'browser:clearData': () => void;
  'creators:state': () => CreatorState;
  'creators:list': () => Creator[];
  'creators:redeem': (code: string) => CreatorResult;
  'creators:clear': () => void;
}
