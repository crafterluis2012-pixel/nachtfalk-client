import { useEffect, useState, type ReactNode } from 'react';
import { ExternalLink, FolderOpen, Image, LogOut, UserPlus } from 'lucide-react';
import { call, useStore } from '../state';
import { Button, CommitInput, Confirm, HotkeyInput, Row, Select, Slider, Toggle } from '../ui/controls';
import { Body, Face } from '../ui/Skin';
import { useLogin } from './HomePage';
import { ColorInput } from './ProfilesPage';

const SECTIONS = [
  ['design', 'Design'], ['audio', 'Audio'], ['soundboard', 'Soundboard'], ['browser', 'Browser'],
  ['account', 'Account'], ['minecraft', 'Minecraft'], ['performance', 'Leistung'], ['notifications', 'Benachrichtigungen'],
] as const;
const ACCENTS = ['#f2a93b', '#e4572e', '#5fbf8f', '#4aa8d8', '#d8688f', '#e9efe9'];
const percent = (v: number): string => `${Math.round(v * 100)} %`;

function Design(): ReactNode {
  const { settings: { design }, change, attempt } = useStore();
  const pick = (slot: 'background' | 'logo'): void => void attempt(call('app:pickImage', slot)).then((name) => {
    if (name) change((s) => { if (slot === 'logo') s.design.logoImage = name; else { s.design.backgroundImage = name; s.design.background = 'image'; } });
  });
  return <>
    <Row title="Akzentfarbe"><div className="accents">{ACCENTS.map((c) => <button type="button" key={c} aria-label={`Farbe ${c}`} aria-pressed={design.accent === c} style={{ background: c }} onClick={() => change((s) => { s.design.accent = c; })} />)}<ColorInput label="Eigene Farbe" value={design.accent} onCommit={(v) => change((s) => { s.design.accent = v; })} /></div></Row>
    <Row title="Hintergrund"><Select label="Hintergrund" value={design.background} onChange={(v) => change((s) => { s.design.background = v; })}
      options={[{ value: 'dusk', label: 'Dämmerung' }, { value: 'forest', label: 'Nachtwald' }, { value: 'ember', label: 'Glut' }, { value: 'plain', label: 'Einfarbig' }, ...(design.backgroundImage ? [{ value: 'image' as const, label: 'Eigenes Bild' }] : [])]} /></Row>
    <Row title="Eigenes Hintergrundbild"><Button onClick={() => pick('background')}><Image size={16} />Bild wählen</Button></Row>
    <Row title="Eigenes Logo" hint="Erscheint auf der Startseite und im Menü."><Button onClick={() => pick('logo')}><Image size={16} />Logo wählen</Button>{design.logoImage && <Button variant="ghost" onClick={() => change((s) => { delete s.design.logoImage; })}>Zurücksetzen</Button>}</Row>
    <Row title="Animationen"><Toggle label="Animationen" checked={design.animations} onChange={(v) => change((s) => { s.design.animations = v; })} /></Row>
    <Row title="Kompakte Darstellung"><Toggle label="Kompakte Darstellung" checked={design.compact} onChange={(v) => change((s) => { s.design.compact = v; })} /></Row>
  </>;
}

function Audio(): ReactNode {
  const { settings: { audio }, change } = useStore();
  return <>
    <Row title="Klicktöne im Client"><Toggle label="Klicktöne" checked={audio.uiSounds} onChange={(v) => change((s) => { s.audio.uiSounds = v; })} /></Row>
    <Row title="Lautstärke der Klicktöne"><Slider label="Lautstärke der Klicktöne" min={0} max={1} step={0.05} value={audio.uiVolume} format={percent} onChange={(v) => change((s) => { s.audio.uiVolume = v; })} /></Row>
  </>;
}

function Soundboard(): ReactNode {
  const { settings: { soundboard: sb }, change } = useStore();
  const [devices, setDevices] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    const load = (): void => void navigator.mediaDevices.enumerateDevices().then((list) => setDevices(
      list.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => ({ value: d.deviceId, label: d.label || `Gerät ${i + 1}` })),
    ));
    load();
    navigator.mediaDevices.addEventListener('devicechange', load);
    return () => navigator.mediaDevices.removeEventListener('devicechange', load);
  }, []);
  // Ein abgezogenes Gerät bleibt als Auswahl sichtbar, damit klar ist, was eingestellt ist.
  const withCurrent = (id: string): { value: string; label: string }[] => id && id !== 'default' && !devices.some((d) => d.value === id) ? [...devices, { value: id, label: 'Nicht angeschlossen' }] : devices;
  return <>
    <Row title="Lautstärke"><Slider label="Lautstärke" min={0} max={1} step={0.01} value={sb.volume} format={percent} onChange={(v) => change((s) => { s.soundboard.volume = v; })} /></Row>
    <Row title="Ausgabegerät"><Select label="Ausgabegerät" value={sb.outputDevice} options={[{ value: 'default', label: 'Standardgerät' }, ...withCurrent(sb.outputDevice)]} onChange={(v) => change((s) => { s.soundboard.outputDevice = v; })} /></Row>
    <Row title="Zusätzliches Gerät" hint="Für Voice-Chats: Wähle hier ein virtuelles Audiokabel und stelle dasselbe Kabel im Voice-Chat als Mikrofon ein. Beachte die Regeln des Servers.">
      <Select label="Zusätzliches Gerät" value={sb.secondDevice} options={[{ value: '', label: 'Keins, nur lokal' }, ...withCurrent(sb.secondDevice)]} onChange={(v) => change((s) => { s.soundboard.secondDevice = v; })} /></Row>
    <Row title="Mehrere Sounds gleichzeitig"><Toggle label="Mehrere Sounds gleichzeitig" checked={sb.overlap} onChange={(v) => change((s) => { s.soundboard.overlap = v; })} /></Row>
    <Row title="Tastenkürzel überall aktiv" hint="Belegte Kürzel stehen anderen Programmen dann nicht zur Verfügung."><Toggle label="Tastenkürzel überall aktiv" checked={sb.globalHotkeys} onChange={(v) => change((s) => { s.soundboard.globalHotkeys = v; })} /></Row>
    <Row title="Kürzel: alle Sounds stoppen"><HotkeyInput label="Alle Sounds stoppen" value={sb.stopHotkey} onChange={(v) => change((s) => { s.soundboard.stopHotkey = v; })} /></Row>
  </>;
}

function Browser(): ReactNode {
  const { settings: { browser }, change, attempt, toast } = useStore();
  const [confirm, setConfirm] = useState(false);
  return <>
    <Row title="Startseite"><CommitInput label="Startseite" value={browser.homepage} onCommit={(v) => change((s) => { s.browser.homepage = /^https?:\/\//i.test(v) ? v : `https://${v}`; })} /></Row>
    <Row title="Suchmaschine"><Select label="Suchmaschine" value={browser.searchEngine} options={[{ value: 'google', label: 'Google' }, { value: 'duckduckgo', label: 'DuckDuckGo' }, { value: 'bing', label: 'Bing' }]} onChange={(v) => change((s) => { s.browser.searchEngine = v; })} /></Row>
    <Row title="Tabs beim Öffnen wiederherstellen"><Toggle label="Tabs wiederherstellen" checked={browser.restoreTabs} onChange={(v) => change((s) => { s.browser.restoreTabs = v; })} /></Row>
    <Row title="Webseiten dürfen Benachrichtigungen senden"><Toggle label="Website-Benachrichtigungen" checked={browser.allowNotifications} onChange={(v) => change((s) => { s.browser.allowNotifications = v; })} /></Row>
    <Row title="Browserdaten beim Beenden löschen"><Toggle label="Beim Beenden löschen" checked={browser.clearOnExit} onChange={(v) => change((s) => { s.browser.clearOnExit = v; })} /></Row>
    <Row title="Browserdaten" hint="Der Browser speichert keine Passwörter. Cookies halten dich auf Webseiten angemeldet."><Button onClick={() => setConfirm(true)}>Jetzt löschen</Button></Row>
    {confirm && <Confirm title="Browserdaten löschen?" text="Cookies und Zwischenspeicher werden gelöscht. Du wirst auf allen Webseiten abgemeldet." action="Löschen" onClose={() => setConfirm(false)}
      onConfirm={() => void attempt(call('browser:clearData').then(() => true)).then((ok) => { if (ok) toast({ kind: 'success', title: 'Browserdaten gelöscht' }); })} />}
  </>;
}

function Account(): ReactNode {
  const { accounts, account, setAccounts, info, settings, change, attempt, spotify } = useStore();
  const { busy, login, cancel } = useLogin();
  const link = (url: string) => (): void => void attempt(call('app:openExternal', url));
  return <>
    {account && <section className="account-card">{account.skin ? <Body skin={account.skin} slim={account.slim} height={160} /> : <Face size={80} />}
      <div className="grow"><h2>{account.name}</h2><p className="hint">Minecraft: Java Edition, Lizenz bestätigt</p><dl><dt>UUID</dt><dd>{account.uuid}</dd><dt>Skin-Modell</dt><dd>{account.slim ? 'Schmal (Alex)' : 'Klassisch (Steve)'}</dd><dt>Umhänge</dt><dd>{account.capes.join(', ') || 'Keine'}</dd></dl></div></section>}
    {accounts.length > 0 && <ul className="accounts">{accounts.map((a) => <li key={a.uuid}><Face skin={a.skin} size={32} /><b className="grow">{a.name}</b>
      {a.needsLogin && <span className="hint warn">Anmeldung abgelaufen</span>}
      {!a.active && <Button onClick={() => void attempt(call('accounts:select', a.uuid)).then((l) => { if (l) setAccounts(l); })}>Wechseln</Button>}
      <Button variant="ghost" onClick={() => void attempt(call('accounts:logout', a.uuid)).then((l) => { if (l) setAccounts(l); })}><LogOut size={15} />Abmelden</Button></li>)}</ul>}
    <Row title="Microsoft-Konto" hint={info.microsoftConfigured ? 'Die Anmeldung läuft auf der Microsoft-Seite in deinem Browser. Der Client sieht dein Passwort nicht.' : 'Trage zuerst eine Microsoft-Client-ID ein.'}>
      {busy ? <Button onClick={cancel}>Anmeldung abbrechen</Button> : <Button variant="primary" disabled={!info.microsoftConfigured} onClick={login}><UserPlus size={16} />{accounts.length ? 'Weiteres Konto' : 'Anmelden'}</Button>}</Row>
    <Row title="Spotify" hint={spotify.connected ? `Verbunden${spotify.user ? ` als ${spotify.user}` : ''}` : 'Nicht verbunden'}>
      {spotify.connected ? <Button variant="ghost" onClick={() => void attempt(call('spotify:logout'))}><LogOut size={15} />Trennen</Button> : <Button disabled={!spotify.configured} onClick={() => void attempt(call('spotify:login'))}>Verbinden</Button>}</Row>
    <h3 className="section-title">Zugangsdaten für Entwickler</h3>
    <p className="hint">Client-IDs sind öffentlich und keine Passwörter. Gib hier niemals ein „Client Secret“ ein.</p>
    <Row title="Microsoft-Client-ID" hint="Weiterleitungsadresse in Entra: http://localhost"><CommitInput label="Microsoft-Client-ID" value={settings.microsoftClientId} placeholder="00000000-0000-0000-0000-000000000000" onCommit={(v) => change((s) => { s.microsoftClientId = v; })} /><Button variant="ghost" onClick={link('https://entra.microsoft.com/')}><ExternalLink size={15} />Entra</Button></Row>
    <Row title="Spotify-Client-ID" hint="Redirect-URI im Dashboard: http://127.0.0.1:43821/callback"><CommitInput label="Spotify-Client-ID" value={settings.spotifyClientId} onCommit={(v) => change((s) => { s.spotifyClientId = v; })} /><Button variant="ghost" onClick={link('https://developer.spotify.com/dashboard')}><ExternalLink size={15} />Dashboard</Button></Row>
    <Row title="Creator-Server" hint="Leer lassen für den mitgelieferten Eintrag."><CommitInput label="Creator-Server" value={settings.backendUrl} placeholder="https://…" onCommit={(v) => change((s) => { s.backendUrl = v; })} /></Row>
  </>;
}

function Minecraft(): ReactNode {
  const { settings: { minecraft }, change, go, info, attempt } = useStore();
  return <>
    <Row title="Beim Spielstart"><Select label="Beim Spielstart" value={minecraft.onLaunch} options={[{ value: 'minimize', label: 'Client minimieren' }, { value: 'hide', label: 'Client ausblenden' }, { value: 'keep', label: 'Client offen lassen' }]} onChange={(v) => change((s) => { s.minecraft.onLaunch = v; })} /></Row>
    <Row title="Snapshots anzeigen" hint="Vorabversionen können Welten beschädigen."><Toggle label="Snapshots" checked={minecraft.showSnapshots} onChange={(v) => change((s) => { s.minecraft.showSnapshots = v; })} /></Row>
    <Row title="Version, Fenstergröße und HUD" hint="Diese Werte gelten je Profil."><Button onClick={() => go('profiles')}>Profile öffnen</Button></Row>
    <Row title="Datenordner" hint={<span className="path">{info.dataDir}</span>}><Button onClick={() => void attempt(call('app:openFolder', 'data'))}><FolderOpen size={16} />Öffnen</Button></Row>
  </>;
}

function Performance(): ReactNode {
  const { settings: { performance }, change, go } = useStore();
  return <>
    <Row title="Spiel mit höherer Priorität starten" hint="Hilft, wenn im Hintergrund andere Programme arbeiten."><Toggle label="Höhere Priorität" checked={performance.highPriority} onChange={(v) => change((s) => { s.performance.highPriority = v; })} /></Row>
    <Row title="Gleichzeitige Downloads"><Slider label="Gleichzeitige Downloads" min={1} max={32} value={performance.downloadConcurrency} onChange={(v) => change((s) => { s.performance.downloadConcurrency = v; })} /></Row>
    <Row title="Arbeitsspeicher und Grafik" hint="Diese Werte gelten je Profil."><Button onClick={() => go('profiles')}>Profile öffnen</Button></Row>
    <Row title="Leistungs-Mods" hint="Sodium, Lithium und weitere mit einem Klick."><Button onClick={() => go('mods')}>Mods öffnen</Button></Row>
  </>;
}

function Notifications(): ReactNode {
  const { settings: { notifications: n }, change } = useStore();
  const items = [['system', 'Als Systembenachrichtigung zeigen', 'Nur wenn der Client im Hintergrund ist.'], ['game', 'Spielstart und Abstürze', ''], ['downloads', 'Downloads und Browser', ''], ['spotify', 'Neuer Spotify-Titel', '']] as const;
  return <>{items.map(([key, title, hint]) => <Row key={key} title={title} hint={hint || undefined}><Toggle label={title} checked={n[key]} onChange={(v) => change((s) => { s.notifications[key] = v; })} /></Row>)}</>;
}

const VIEWS: Record<string, () => ReactNode> = { design: Design, audio: Audio, soundboard: Soundboard, browser: Browser, account: Account, minecraft: Minecraft, performance: Performance, notifications: Notifications };

export function SettingsPage(): ReactNode {
  const { section, go, info } = useStore();
  const View = VIEWS[section] ?? Design;
  return <div className="split">
    <aside className="list-pane"><header><h1>Einstellungen</h1></header>
      <ul>{SECTIONS.map(([id, label]) => <li key={id}><button type="button" aria-current={id === section} onClick={() => go('settings', id)}>{label}</button></li>)}</ul>
      <p className="hint version">Version {info.version}<br />Kein offizielles Minecraft-Produkt. Nicht von Mojang oder Microsoft genehmigt oder mit ihnen verbunden.</p></aside>
    <section className="detail" key={section}><header className="detail-head"><h2>{SECTIONS.find(([id]) => id === section)?.[1]}</h2></header><View /></section>
  </div>;
}
