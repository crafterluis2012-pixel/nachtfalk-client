import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Copy, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { HUD_IDS, type HudId, type Loader, type Profile, type VersionInfo } from '../../shared/types';
import { call, useStore } from '../state';
import { Button, CommitInput, Confirm, Dialog, IconButton, Row, Select, Slider, Tabs, Toggle } from '../ui/controls';

export const HUD_LABELS: Record<HudId, { label: string; sample: string }> = {
  fps: { label: 'FPS', sample: '144 FPS' }, ping: { label: 'Ping', sample: '23 ms' }, coords: { label: 'Koordinaten', sample: 'XYZ 128 / 64 / -40' },
  clock: { label: 'Uhrzeit', sample: '20:15' }, cps: { label: 'Klicks pro Sekunde', sample: '7 | 2 CPS' }, keystrokes: { label: 'Tastenanzeige', sample: 'W A S D' },
  server: { label: 'Server', sample: 'mein-server.de' }, spotify: { label: 'Spotify-Titel', sample: '♪ Songtitel' },
};

let versionCache: Promise<VersionInfo[]> | undefined;
export function useVersions(): VersionInfo[] {
  const { attempt } = useStore();
  const [list, setList] = useState<VersionInfo[]>([]);
  useEffect(() => {
    versionCache ??= call('versions:list').catch((e: unknown) => { versionCache = undefined; throw e; });
    void attempt(versionCache).then((v) => { if (v) setList(v); });
  }, [attempt]);
  return list;
}

function VersionSelect({ value, loader, onChange }: { value: string; loader: Loader; onChange: (id: string) => void }): ReactNode {
  const { settings } = useStore();
  const versions = useVersions();
  const options = versions
    .filter((v) => v.id === value || ((settings.minecraft.showSnapshots || v.type === 'release') && (loader === 'vanilla' || v.fabric)))
    .map((v) => ({ value: v.id, label: v.type === 'snapshot' ? `${v.id} (Snapshot)` : v.id }));
  return <Select label="Minecraft-Version" value={value} options={options.length ? options : [{ value, label: value || 'Wird geladen …' }]} onChange={onChange} />;
}

const LOADERS = [{ value: 'fabric' as const, label: 'Fabric (mit Mods)' }, { value: 'vanilla' as const, label: 'Vanilla (ohne Mods)' }];

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Profile) => void }): ReactNode {
  const { attempt } = useStore();
  const versions = useVersions();
  const [name, setName] = useState('');
  const [loader, setLoader] = useState<Loader>('fabric');
  const [version, setVersion] = useState('');
  const chosen = version || versions.find((v) => v.type === 'release' && (loader === 'vanilla' || v.fabric))?.id || '';
  return <Dialog title="Neues Profil" onClose={onClose} actions={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button>
    <Button variant="primary" disabled={!chosen} onClick={() => void attempt(call('profiles:create', { name: name || `Minecraft ${chosen}`, mcVersion: chosen, loader })).then((p) => { if (p) { onCreated(p); onClose(); } })}>Profil erstellen</Button></>}>
    <Row title="Name"><input className="input" autoFocus aria-label="Name" maxLength={40} placeholder={chosen ? `Minecraft ${chosen}` : ''} value={name} onChange={(e) => setName(e.target.value)} /></Row>
    <Row title="Art"><Select label="Art" value={loader} options={LOADERS} onChange={setLoader} /></Row>
    <Row title="Version"><VersionSelect value={chosen} loader={loader} onChange={setVersion} /></Row>
  </Dialog>;
}

function HudEditor({ profile, save }: { profile: Profile; save: (patch: (p: Profile) => void) => void }): ReactNode {
  const [drag, setDrag] = useState<{ id: HudId; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const grip = useRef({ dx: 0, dy: 0 });
  const { hud } = profile;
  const move = (id: HudId, x: number, y: number): void => save((p) => { p.hud.elements[id].x = Math.min(1, Math.max(0, x)); p.hud.elements[id].y = Math.min(1, Math.max(0, y)); });
  return <>
    <div className="hud-preview" ref={box}>
      {HUD_IDS.filter((id) => hud.elements[id].enabled).map((id) => {
        const pos = drag?.id === id ? drag : hud.elements[id];
        return <button type="button" key={id} className={`hud-item ${hud.background ? 'boxed' : ''}`} aria-label={`${HUD_LABELS[id].label} verschieben`}
          style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transform: `scale(${hud.scale})`, borderColor: hud.accent, textShadow: hud.textShadow ? '1px 1px #000' : 'none' }}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            grip.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ id, x: hud.elements[id].x, y: hud.elements[id].y });
          }}
          onPointerMove={(e) => {
            if (drag?.id !== id || !box.current) return;
            const b = box.current.getBoundingClientRect(), r = e.currentTarget.getBoundingClientRect();
            setDrag({ id, x: Math.min(Math.max(0, e.clientX - grip.current.dx - b.left), b.width - r.width) / b.width, y: Math.min(Math.max(0, e.clientY - grip.current.dy - b.top), b.height - r.height) / b.height });
          }}
          onPointerUp={() => { if (drag) move(id, drag.x, drag.y); setDrag(null); }}
          onKeyDown={(e) => {
            const step = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
            if (step) { e.preventDefault(); move(id, hud.elements[id].x + step[0]!, hud.elements[id].y + step[1]!); }
          }}>{HUD_LABELS[id].sample}</button>;
      })}
    </div>
    <p className="hint">Ziehe die Anzeigen an ihren Platz. Im Spiel öffnet die rechte Umschalttaste denselben Editor.</p>
    <div className="hud-toggles">
      {HUD_IDS.map((id) => <label key={id}><Toggle label={HUD_LABELS[id].label} checked={hud.elements[id].enabled} onChange={(v) => save((p) => { p.hud.elements[id].enabled = v; })} />{HUD_LABELS[id].label}</label>)}
    </div>
    <Row title="Größe"><LiveSlider label="HUD-Größe" value={hud.scale} min={0.5} max={2.5} step={0.1} format={(v) => `${Math.round(v * 100)} %`} onCommit={(v) => save((p) => { p.hud.scale = v; })} /></Row>
    <Row title="Hintergrund hinter den Anzeigen"><Toggle label="Hintergrund" checked={hud.background} onChange={(v) => save((p) => { p.hud.background = v; })} /></Row>
    <Row title="Textschatten"><Toggle label="Textschatten" checked={hud.textShadow} onChange={(v) => save((p) => { p.hud.textShadow = v; })} /></Row>
    <Row title="Farbe im Spiel"><ColorInput label="Farbe im Spiel" value={hud.accent} onCommit={(v) => save((p) => { p.hud.accent = v; })} /></Row>
    <Row title="Nachtfalk-Hauptmenü im Spiel" hint="Ersetzt den Minecraft-Titelbildschirm."><Toggle label="Eigenes Hauptmenü" checked={hud.customMenu} onChange={(v) => save((p) => { p.hud.customMenu = v; })} /></Row>
  </>;
}

/** Regler, der während des Ziehens nur anzeigt und erst beim Loslassen speichert. */
export function LiveSlider(props: Omit<Parameters<typeof Slider>[0], 'onChange' | 'onCommit'> & { onCommit: (v: number) => void }): ReactNode {
  const [value, setValue] = useState(props.value);
  useEffect(() => setValue(props.value), [props.value]);
  return <Slider {...props} value={value} onChange={setValue} onCommit={(v) => { if (v !== props.value) props.onCommit(v); }} />;
}

export function ColorInput({ label, value, onCommit }: { label: string; value: string; onCommit: (v: string) => void }): ReactNode {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return;
    const timer = setTimeout(() => onCommit(draft), 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);
  return <input type="color" className="color" aria-label={label} value={draft} onChange={(e) => setDraft(e.target.value)} />;
}

type Section = 'general' | 'performance' | 'hud';

export function ProfilesPage(): ReactNode {
  const { profiles, setProfiles, activeProfile, activate, attempt, info, game } = useStore();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [section, setSection] = useState<Section>('general');
  const profile = activeProfile;
  const running = game.status !== 'idle' && game.profileId === profile.id;
  const maxMemory = useMemo(() => Math.max(2048, Math.floor((info.totalMemoryMb - 1024) / 512) * 512), [info.totalMemoryMb]);

  const save = (patch: (p: Profile) => void): void => {
    const next = structuredClone(profile);
    patch(next);
    void attempt(call('profiles:save', next)).then((list) => { if (list) setProfiles(list); });
  };
  const added = (p: Profile): void => { setProfiles([...profiles, p]); activate(p.id); };

  return <div className="split">
    <aside className="list-pane">
      <header><h1>Profile</h1><IconButton label="Neues Profil" onClick={() => setCreating(true)}><Plus size={20} /></IconButton></header>
      <ul>{profiles.map((p) => <li key={p.id}><button type="button" aria-current={p.id === profile.id} onClick={() => activate(p.id)}>
        <span className="swatch" style={{ background: p.color }} /><span><b>{p.name}</b><small>{p.mcVersion}{p.loader === 'fabric' ? ', Fabric' : ', Vanilla'}</small></span></button></li>)}</ul>
    </aside>
    <section className="detail">
      <header className="detail-head">
        <h2>{profile.name}</h2>
        <div className="actions">
          <IconButton label="Ordner öffnen" onClick={() => void attempt(call('app:openFolder', 'profile', profile.id))}><FolderOpen size={18} /></IconButton>
          <IconButton label="Profil duplizieren" onClick={() => void attempt(call('profiles:duplicate', profile.id)).then((p) => { if (p) added(p); })}><Copy size={18} /></IconButton>
          <IconButton label="Profil löschen" disabled={profiles.length < 2 || running} onClick={() => setDeleting(true)}><Trash2 size={18} /></IconButton>
        </div>
      </header>
      <Tabs label="Bereich" value={section} onChange={setSection} options={[{ value: 'general', label: 'Allgemein' }, { value: 'performance', label: 'Leistung' }, { value: 'hud', label: 'HUD' }]} />
      <fieldset disabled={running} className="plain">
        {running && <p className="hint warn">Dieses Profil läuft gerade. Änderungen sind nach dem Beenden möglich.</p>}
        {section === 'general' && <>
          <Row title="Name"><CommitInput label="Name" value={profile.name} onCommit={(v) => save((p) => { p.name = v; })} /></Row>
          <Row title="Farbe"><ColorInput label="Profilfarbe" value={profile.color} onCommit={(v) => save((p) => { p.color = v; })} /></Row>
          <Row title="Minecraft-Version"><VersionSelect value={profile.mcVersion} loader={profile.loader} onChange={(v) => save((p) => { p.mcVersion = v; })} /></Row>
          <Row title="Art" hint="HUD und Ingame-Menü brauchen Fabric."><Select label="Art" value={profile.loader} options={LOADERS} onChange={(v) => save((p) => { p.loader = v; })} /></Row>
          <Row title="Fenstergröße"><div className="pair"><CommitInput label="Breite" type="number" value={String(profile.width)} onCommit={(v) => save((p) => { p.width = Number(v); })} /><span>×</span><CommitInput label="Höhe" type="number" value={String(profile.height)} onCommit={(v) => save((p) => { p.height = Number(v); })} /></div></Row>
        </>}
        {section === 'performance' && <>
          <Row title="Arbeitsspeicher" hint={profile.memoryMb > info.totalMemoryMb / 2 ? 'Mehr als die Hälfte deines Speichers kann den Computer ausbremsen.' : 'Für die meisten Modpakete reichen 4 bis 6 GB.'}>
            <LiveSlider label="Arbeitsspeicher" value={profile.memoryMb} min={1024} max={maxMemory} step={512} format={(v) => `${(v / 1024).toLocaleString('de')} GB`} onCommit={(v) => save((p) => { p.memoryMb = v; })} /></Row>
          <Row title="Speicherbereinigung" hint="ZGC verkürzt Ruckler, braucht aber mehr Speicher und Java 21."><Select label="Speicherbereinigung" value={profile.gc} onChange={(v) => save((p) => { p.gc = v; })} options={[{ value: 'auto', label: 'Java-Standard' }, { value: 'g1', label: 'G1, abgestimmt' }, { value: 'zgc', label: 'ZGC' }]} /></Row>
          <Row title="Zusätzliche Java-Argumente"><CommitInput label="Java-Argumente" value={profile.jvmArgs} placeholder="-Dbeispiel=wert" onCommit={(v) => save((p) => { p.jvmArgs = v; })} /></Row>
          <Row title="Grafikwerte vor dem Start setzen" hint="Überschreibt die folgenden Werte in den Minecraft-Optionen."><Toggle label="Grafikwerte setzen" checked={profile.options.manage} onChange={(v) => save((p) => { p.options.manage = v; })} /></Row>
          {profile.options.manage && <>
            <Row title="FPS-Grenze"><LiveSlider label="FPS-Grenze" value={profile.options.maxFps} min={30} max={260} step={10} format={(v) => v === 260 ? 'Unbegrenzt' : String(v)} onCommit={(v) => save((p) => { p.options.maxFps = v; })} /></Row>
            <Row title="Sichtweite"><LiveSlider label="Sichtweite" value={profile.options.renderDistance} min={2} max={32} format={(v) => `${v} Chunks`} onCommit={(v) => save((p) => { p.options.renderDistance = v; })} /></Row>
            <Row title="Simulationsweite"><LiveSlider label="Simulationsweite" value={profile.options.simulationDistance} min={5} max={32} format={(v) => `${v} Chunks`} onCommit={(v) => save((p) => { p.options.simulationDistance = v; })} /></Row>
            <Row title="VSync"><Toggle label="VSync" checked={profile.options.vsync} onChange={(v) => save((p) => { p.options.vsync = v; })} /></Row>
            <Row title="Vollbild"><Toggle label="Vollbild" checked={profile.options.fullscreen} onChange={(v) => save((p) => { p.options.fullscreen = v; })} /></Row>
          </>}
        </>}
        {section === 'hud' && (profile.loader === 'fabric' ? <HudEditor profile={profile} save={save} /> : <p className="hint">Das HUD braucht ein Profil mit Fabric.</p>)}
      </fieldset>
    </section>
    {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={added} />}
    {deleting && <Confirm title="Profil löschen?" text={`„${profile.name}“ wird samt Welten, Mods und Screenshots endgültig gelöscht.`} action="Endgültig löschen" onClose={() => setDeleting(false)}
      onConfirm={() => void attempt(call('profiles:delete', profile.id)).then((list) => { if (list) { setProfiles(list); activate(list[0]!.id); } })} />}
  </div>;
}
