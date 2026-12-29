import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, Globe, Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import type { SpotifyPlaylist, SpotifyTrack } from '../../shared/types';
import { call, useStore } from '../state';
import { Button, Empty, formatTime, IconButton } from '../ui/controls';
import { LiveSlider } from './ProfilesPage';

function useProgress(track?: SpotifyTrack): number {
  const [now, setNow] = useState(track?.progressMs ?? 0);
  useEffect(() => {
    if (!track) return;
    const start = performance.now();
    setNow(track.progressMs);
    if (!track.playing) return;
    const timer = setInterval(() => setNow(Math.min(track.durationMs, track.progressMs + performance.now() - start)), 500);
    return () => clearInterval(timer);
  }, [track]);
  return now;
}

function Controls({ size }: { size: number }): ReactNode {
  const { spotify, attempt } = useStore();
  const playing = spotify.track?.playing;
  const blocked = spotify.canControl === false;
  const run = (action: 'play' | 'pause' | 'next' | 'previous') => (): void => void attempt(call('spotify:control', action));
  return <div className="controls">
    <IconButton label="Vorheriger Titel" disabled={blocked} onClick={run('previous')}><SkipBack size={size} fill="currentColor" /></IconButton>
    <IconButton label={playing ? 'Pause' : 'Abspielen'} disabled={blocked} className="main" onClick={run(playing ? 'pause' : 'play')}>{playing ? <Pause size={size} fill="currentColor" /> : <Play size={size} fill="currentColor" />}</IconButton>
    <IconButton label="Nächster Titel" disabled={blocked} onClick={run('next')}><SkipForward size={size} fill="currentColor" /></IconButton>
  </div>;
}

export function MiniPlayer(): ReactNode {
  const { spotify, go } = useStore();
  if (!spotify.connected || !spotify.track) return <button type="button" className="mini-empty" onClick={() => go('spotify')}><Music2 size={16} />{spotify.connected ? 'Auf Spotify läuft gerade nichts' : 'Spotify verbinden'}</button>;
  const { track } = spotify;
  return <div className="mini">
    <button type="button" className="mini-track" onClick={() => go('spotify')}>{track.cover && <img src={track.cover} alt="" />}<span><b>{track.title}</b><small>{track.artist}</small></span></button>
    <Controls size={16} />
  </div>;
}

export function SpotifyPage(): ReactNode {
  const { spotify, attempt, go } = useStore();
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>();
  const [busy, setBusy] = useState(false);
  const progress = useProgress(spotify.track);
  const open = (url: string) => (): void => void attempt(call('app:openExternal', url));
  const openInside = (): void => void attempt(call('browser:open', 'https://open.spotify.com/')).then(() => go('browser'));

  useEffect(() => {
    if (!spotify.connected) { setPlaylists(undefined); return; }
    void attempt(call('spotify:playlists')).then((p) => setPlaylists(p ?? []));
  }, [spotify.connected, attempt]);

  if (!spotify.connected) {
    return <div className="page-flow"><header className="page-head"><div><h1>Spotify</h1></div><Button onClick={openInside}><Globe size={16} />Spotify im Browser öffnen</Button></header>
      {spotify.configured ? <Empty title="Verbinde dein Spotify-Konto" text="Die Anmeldung läuft auf der Spotify-Seite in deinem Browser. Der Client sieht dein Passwort nicht.">
        <Button variant="primary" busy={busy} onClick={() => { setBusy(true); void attempt(call('spotify:login')).finally(() => setBusy(false)); }}>Mit Spotify verbinden</Button></Empty>
        : <Empty title="Spotify braucht eine Client-ID" text="Lege im Spotify-Dashboard eine kostenlose App an und trage ihre Client-ID ein. Der App-Besitzer braucht Premium; bis zu fünf weitere Konten kannst du freischalten.">
          <div className="actions"><Button variant="primary" onClick={() => go('settings', 'account')}>Client-ID eintragen</Button><Button onClick={open('https://developer.spotify.com/dashboard')}><ExternalLink size={16} />Dashboard öffnen</Button></div></Empty>}
    </div>;
  }
  const { track } = spotify;
  return <div className="page-flow">
    <header className="page-head"><div><h1>Spotify</h1><p>{spotify.user ? `Verbunden als ${spotify.user}` : 'Verbunden'}</p></div>
      <div className="actions"><Button onClick={openInside}><Globe size={16} />Im Browser öffnen</Button><Button variant="ghost" onClick={() => void attempt(call('spotify:logout'))}>Trennen</Button></div></header>
    {spotify.error && <p className="banner warn">{spotify.error}</p>}
    {spotify.canControl === false && <p className="banner">Spotify erlaubt die Steuerung nur mit Premium. Titelanzeige und Playlists funktionieren weiter.</p>}
    <section className="now">
      {track?.cover ? <img src={track.cover} alt={`Cover von ${track.album}`} /> : <div className="cover-empty"><Music2 size={48} strokeWidth={1} /></div>}
      <div className="now-body">
        {track ? <><h2>{track.title}</h2><p>{track.artist}</p><p className="hint">{track.album}</p>
          <div className="time"><span>{formatTime(progress)}</span><div className="bar"><span style={{ transform: `scaleX(${track.durationMs ? progress / track.durationMs : 0})` }} /></div><span>{formatTime(track.durationMs)}</span></div></>
          : <><h2>Gerade läuft nichts</h2><p>Starte einen Titel in Spotify oder wähle unten eine Playlist.</p></>}
        <div className="now-controls"><Controls size={22} />
          {spotify.volume !== undefined && spotify.canControl !== false && <><Volume2 size={18} /><LiveSlider label="Spotify-Lautstärke" min={0} max={100} value={spotify.volume} format={(v) => `${v} %`} onCommit={(v) => void attempt(call('spotify:volume', v))} /></>}
          {track?.url && <Button variant="ghost" onClick={open(track.url)}><ExternalLink size={15} />Auf Spotify ansehen</Button>}
        </div>
      </div>
    </section>
    <h2 className="section-title">Deine Playlists</h2>
    {!playlists ? <p className="hint"><span className="spinner" /> Wird geladen</p> : playlists.length ? <div className="playlists">{playlists.map((p) => <div key={p.id} className="playlist">
      <button type="button" disabled={spotify.canControl === false} title={`${p.name} abspielen`} onClick={() => void attempt(call('spotify:playPlaylist', p.uri))}>
        {p.cover ? <img src={p.cover} alt="" loading="lazy" /> : <div className="cover-empty"><Music2 size={28} strokeWidth={1} /></div>}<span className="overlay"><Play size={26} fill="currentColor" /></span></button>
      <b>{p.name}</b><small>{p.tracks !== undefined ? `${p.tracks} Titel` : p.owner}</small>
    </div>)}</div> : <p className="hint">Du hast noch keine Playlists.</p>}
  </div>;
}
