import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, FileText, FolderOpen, Play, Square } from 'lucide-react';
import type { CreatorState } from '../../shared/types';
import logo from '../logo.svg';
import { call, listen, useStore } from '../state';
import { Button, Dialog } from '../ui/controls';
import { Body } from '../ui/Skin';
import { MiniPlayer } from './SpotifyPage';

export function useLogin(): { busy: boolean; login: () => void; cancel: () => void } {
  const { attempt, setAccounts, toast } = useStore();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    cancel: () => void call('accounts:cancelLogin'),
    login: () => {
      setBusy(true);
      void attempt(call('accounts:login')).then((list) => {
        setBusy(false);
        if (!list) return;
        setAccounts(list);
        toast({ kind: 'success', title: `Willkommen, ${list.find((a) => a.active)?.name ?? ''}` });
      });
    },
  };
}

function LogDialog({ onClose }: { onClose: () => void }): ReactNode {
  const [lines, setLines] = useState<string[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void call('game:logs').then(setLines);
    return listen('game:log', (line) => setLines((old) => [...old.slice(-1999), line]));
  }, []);
  useEffect(() => end.current?.scrollIntoView(), [lines]);
  return <Dialog title="Spielprotokoll" onClose={onClose} actions={<>
    <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(lines.join('\n'))}>Alles kopieren</Button><Button onClick={onClose}>Schließen</Button></>}>
    <pre className="log">{lines.length ? lines.join('\n') : 'Noch keine Einträge. Das Protokoll füllt sich, sobald das Spiel über diesen Client läuft.'}<div ref={end} /></pre>
  </Dialog>;
}

export function HomePage(): ReactNode {
  const { account, info, game, profiles, activeProfile, activate, attempt, go, settings } = useStore();
  const { busy, login, cancel } = useLogin();
  const [log, setLog] = useState(false);
  const [creator, setCreator] = useState<CreatorState>({});
  useEffect(() => { void call('creators:state').then(setCreator); }, []);

  const mine = game.profileId === activeProfile.id;
  const canLogin = info.microsoftConfigured;
  const official = (): void => void attempt(call('game:launchOfficial', activeProfile.id));

  let action: ReactNode;
  if (game.status === 'preparing') {
    action = <div className="launching" role="status">
      <div className="launch-head"><strong>{game.step}</strong><span>{game.progress !== undefined ? `${Math.floor(game.progress * 100)} %` : ''}</span></div>
      <div className={`bar ${game.progress === undefined ? 'unknown' : ''}`}><span style={{ transform: `scaleX(${game.progress ?? 0.3})` }} /></div>
      <Button variant="ghost" onClick={() => void call('game:cancel')}><Square size={14} />Abbrechen</Button>
    </div>;
  } else if (game.status === 'running') {
    action = <div className="launching" role="status"><strong>Minecraft läuft{mine ? '' : ' mit einem anderen Profil'}</strong><Button variant="ghost" onClick={() => setLog(true)}><FileText size={16} />Protokoll ansehen</Button></div>;
  } else if (account && !account.needsLogin) {
    action = <button type="button" className="play" onClick={() => void attempt(call('game:launch', activeProfile.id))}><Play size={26} fill="currentColor" />Spielen</button>;
  } else if (busy) {
    action = <div className="launching" role="status"><strong>Melde dich im geöffneten Browserfenster an</strong><Button variant="ghost" onClick={cancel}>Abbrechen</Button></div>;
  } else if (canLogin) {
    action = <button type="button" className="play" onClick={login}>Mit Microsoft anmelden</button>;
  } else {
    action = <button type="button" className="play" onClick={official}><Play size={26} fill="currentColor" />Spielen</button>;
  }

  return <div className="home">
    <section className="home-main">
      <div className="wordmark">
        <img src={settings.design.logoImage ? `nf://image/${settings.design.logoImage}` : logo} alt="" />
        <h1>Nachtfalk</h1>
      </div>
      {info.latestVersion && <button type="button" className="update" onClick={() => void attempt(call('app:openExternal', info.latestVersion!.url))}>Version {info.latestVersion.version} herunterladen</button>}
      <div className="launch">
        <label className="profile-pick">
          <span className="swatch" style={{ background: activeProfile.color }} />
          <span><b>{activeProfile.name}</b><small>Minecraft {activeProfile.mcVersion}{activeProfile.loader === 'fabric' ? ' mit Fabric' : ''}</small></span>
          <ChevronDown size={18} />
          <select aria-label="Profil wählen" value={activeProfile.id} disabled={game.status !== 'idle'} onChange={(e) => activate(e.target.value)}>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.mcVersion})</option>)}
          </select>
        </label>
        {action}
      </div>
      {game.status === 'idle' && <div className="home-links">
        {canLogin && info.officialLauncher && <button type="button" onClick={official}>Über offiziellen Launcher starten</button>}
        <button type="button" onClick={() => void attempt(call('app:openFolder', 'profile', activeProfile.id))}><FolderOpen size={15} />Spielordner</button>
        <button type="button" onClick={() => setLog(true)}><FileText size={15} />Protokoll</button>
      </div>}
      {!canLogin && game.status === 'idle' && <p className="home-note">
        {info.officialLauncher ? 'Dein Profil öffnet sich im offiziellen Minecraft Launcher. ' : 'Installiere zuerst den offiziellen Minecraft Launcher und starte ihn einmal. '}
        Für den direkten Start trägst du in den <button type="button" onClick={() => go('settings', 'account')}>Account-Einstellungen</button> eine Microsoft-Client-ID ein.
      </p>}
    </section>
    {account?.skin && <aside className="home-player"><span>{account.name}</span><Body skin={account.skin} slim={account.slim} height={300} /></aside>}
    <footer className="home-foot">
      <MiniPlayer />
      <button type="button" className="creator-chip" onClick={() => go('creators')}>
        {creator.creator ? <>Du unterstützt <b>{creator.creator.name}</b></> : 'Creator-Code eingeben'}
      </button>
    </footer>
    {log && <LogDialog onClose={() => setLog(false)} />}
  </div>;
}
