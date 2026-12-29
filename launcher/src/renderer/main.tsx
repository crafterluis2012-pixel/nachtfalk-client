import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles.css';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AudioLines, Blocks, Download, Globe, House, Layers, Minus, Music2, Settings as Gear, Square, Users, X } from 'lucide-react';
import logo from './logo.svg';
import { BrowserPage } from './pages/BrowserPage';
import { CreatorsPage } from './pages/CreatorsPage';
import { HomePage } from './pages/HomePage';
import { ModsPage } from './pages/ModsPage';
import { ProfilesPage } from './pages/ProfilesPage';
import { SettingsPage } from './pages/SettingsPage';
import { SoundboardPage } from './pages/SoundboardPage';
import { SpotifyPage } from './pages/SpotifyPage';
import type { UpdateState } from '../shared/types';
import { call, listen, StoreProvider, useStore, type Page } from './state';
import { Backdrop } from './ui/Backdrop';
import { IconButton } from './ui/controls';
import { Face } from './ui/Skin';
import { Toasts } from './ui/Toasts';

const NAV: { page: Page; label: string; icon: typeof House }[] = [
  { page: 'home', label: 'Spielen', icon: House },
  { page: 'profiles', label: 'Profile', icon: Layers },
  { page: 'mods', label: 'Mods', icon: Blocks },
  { page: 'soundboard', label: 'Sounds', icon: AudioLines },
  { page: 'spotify', label: 'Spotify', icon: Music2 },
  { page: 'browser', label: 'Browser', icon: Globe },
  { page: 'creators', label: 'Creator', icon: Users },
];
const PAGES: Record<Page, () => ReactNode> = {
  home: HomePage, profiles: ProfilesPage, mods: ModsPage, soundboard: SoundboardPage,
  spotify: SpotifyPage, browser: BrowserPage, creators: CreatorsPage, settings: SettingsPage,
};

/** Erscheint in der Titelleiste, sobald es eine neue Version gibt. */
function UpdateButton(): ReactNode {
  const { attempt } = useStore();
  const [update, setUpdate] = useState<UpdateState>({ status: 'none' });
  useEffect(() => { void call('update:state').then(setUpdate); return listen('update:state', setUpdate); }, []);
  if (update.status === 'none') return null;
  if (update.status !== 'available') return <span className="update-progress" role="status">{update.status === 'restarting' ? 'Launcher startet neu …' : `Update wird geladen: ${Math.floor((update.progress ?? 0) * 100)} %`}</span>;
  return <button type="button" className="update-button" onClick={() => void attempt(call('update:install'))}><Download size={14} />Update auf {update.version}</button>;
}

function TitleBar({ children }: { children?: ReactNode }): ReactNode {
  return <header className="titlebar">
    <span className="titlebar-name">Nachtfalk Client</span>
    {children}
    <div className="window-buttons">
      <IconButton label="Minimieren" onClick={() => void call('window:control', 'minimize')}><Minus size={16} /></IconButton>
      <IconButton label="Maximieren" onClick={() => void call('window:control', 'maximize')}><Square size={13} /></IconButton>
      <IconButton label="Schließen" className="close" onClick={() => void call('window:control', 'close')}><X size={16} /></IconButton>
    </div>
  </header>;
}

/** Kurzer, selbst erzeugter Klickton. */
let audio: AudioContext | undefined;
function click(volume: number): void {
  audio ??= new AudioContext();
  const osc = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime;
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(260, now + 0.05);
  gain.gain.setValueAtTime(volume * 0.25, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
  osc.connect(gain).connect(audio.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

function App(): ReactNode {
  const { page, go, settings, account } = useStore();
  const { design } = settings;
  const Current = PAGES[page];

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--accent', design.accent);
    // Dunkle oder helle Schrift auf der Akzentfarbe, je nach Helligkeit.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(design.accent.slice(i, i + 2), 16) / 255) as [number, number, number];
    root.style.setProperty('--on-accent', 0.2126 * r ** 2.2 + 0.7152 * g ** 2.2 + 0.0722 * b ** 2.2 > 0.25 ? '#0d1412' : '#ffffff');
    root.classList.toggle('still', !design.animations);
    root.classList.toggle('compact', design.compact);
  }, [design]);

  useEffect(() => {
    if (!settings.audio.uiSounds) return;
    const onClick = (e: MouseEvent): void => { if ((e.target as Element).closest('button, select')) click(settings.audio.uiVolume); };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [settings.audio]);

  return <div className={`app page-${page}`}>
    <Backdrop design={design} scenic={page === 'home'} />
    <nav className="rail" aria-label="Hauptmenü">
      <img className="rail-logo" src={design.logoImage ? `nf://image/${design.logoImage}` : logo} alt="Nachtfalk" />
      {NAV.map(({ page: p, label, icon: Icon }) => <button type="button" key={p} aria-current={p === page ? 'page' : undefined} onClick={() => go(p)}><Icon size={20} strokeWidth={1.75} /><span>{label}</span></button>)}
      <div className="rail-end">
        <button type="button" aria-current={page === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Gear size={20} strokeWidth={1.75} /><span>Optionen</span></button>
        <button type="button" className="rail-account" title={account ? `Angemeldet als ${account.name}` : 'Anmelden'} onClick={() => go('settings', 'account')}><Face skin={account?.skin} size={32} /></button>
      </div>
    </nav>
    <div className="stage">
      <TitleBar><UpdateButton /></TitleBar>
      <main key={page} className="page"><Current /></main>
    </div>
    {page !== 'browser' && <Toasts />}
  </div>;
}

function Loading({ error }: { error?: string }): ReactNode {
  return <div className="loading"><TitleBar /><img src={logo} alt="" />{error ? <p role="alert">Der Client konnte nicht geladen werden: {error}</p> : <p>Nachtfalk startet …</p>}</div>;
}

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  override state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error): { error: Error } { return { error }; }
  override render(): ReactNode { return this.state.error ? <Loading error={this.state.error.message} /> : this.props.children; }
}

createRoot(document.getElementById('root')!).render(<Boundary><StoreProvider fallback={(error) => <Loading error={error} />}><App /></StoreProvider></Boundary>);
