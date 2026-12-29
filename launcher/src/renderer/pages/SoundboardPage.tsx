import { useState, type ReactNode } from 'react';
import { CircleStop, Pencil, Plus, SlidersHorizontal, Trash2, Volume2 } from 'lucide-react';
import type { Sound } from '../../shared/types';
import { call, useStore } from '../state';
import { Button, Confirm, Dialog, Empty, HotkeyInput, IconButton, prettyKey, Row, Select, Slider, Tabs } from '../ui/controls';

function SoundDialog({ sound, onClose }: { sound: Sound; onClose: () => void }): ReactNode {
  const { library, setLibrary, attempt } = useStore();
  const [draft, setDraft] = useState(sound);
  const [confirm, setConfirm] = useState(false);
  const apply = (work: ReturnType<typeof call<'sounds:update'>>): void => void attempt(work).then((l) => { if (l) { setLibrary(l); onClose(); } });
  if (confirm) return <Confirm title="Sound löschen?" text={`„${sound.name}“ wird aus dem Soundboard gelöscht. Deine Originaldatei bleibt erhalten.`} action="Löschen" onClose={() => setConfirm(false)} onConfirm={() => apply(call('sounds:remove', sound.id))} />;
  return <Dialog title="Sound bearbeiten" onClose={onClose} actions={<><Button variant="danger" onClick={() => setConfirm(true)}><Trash2 size={16} />Löschen</Button><span className="grow" />
    <Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={() => apply(call('sounds:update', draft))}>Speichern</Button></>}>
    <Row title="Name"><input className="input" aria-label="Name" maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Row>
    <Row title="Kategorie"><Select label="Kategorie" value={draft.category} options={library.categories.map((c) => ({ value: c, label: c }))} onChange={(category) => setDraft({ ...draft, category })} /></Row>
    <Row title="Lautstärke"><Slider label="Lautstärke" min={0} max={1} step={0.05} value={draft.volume} format={(v) => `${Math.round(v * 100)} %`} onChange={(volume) => setDraft({ ...draft, volume })} /></Row>
    <Row title="Tastenkürzel" hint="Funktioniert auch, während du im Spiel bist."><HotkeyInput label="Tastenkürzel" value={draft.hotkey} onChange={(hotkey) => setDraft({ ...draft, hotkey })} /></Row>
  </Dialog>;
}

function CategoryDialog({ onClose }: { onClose: () => void }): ReactNode {
  const { library, setLibrary, attempt } = useStore();
  const [names, setNames] = useState(library.categories);
  const [fresh, setFresh] = useState('');
  const save = async (): Promise<void> => {
    // Umbenannte Kategorien behalten ihre Sounds: erst neue Namen anlegen, dann Sounds umhängen, dann aufräumen.
    const renamed = library.categories.map((old, i) => [old, names[i]?.trim()] as const).filter(([old, now]) => now && now !== old);
    const extra = fresh.trim() ? [fresh.trim()] : [];
    const work = async (): Promise<void> => {
      await call('sounds:setCategories', [...library.categories, ...names, ...extra]);
      for (const s of library.sounds) {
        const target = renamed.find(([old]) => old === s.category)?.[1];
        if (target) await call('sounds:update', { ...s, category: target });
      }
      setLibrary(await call('sounds:setCategories', [...names, ...extra]));
      onClose();
    };
    await attempt(work());
  };
  return <Dialog title="Kategorien" onClose={onClose} actions={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={() => void save()}>Speichern</Button></>}>
    <p className="hint">Sounds aus einer geleerten Kategorie wandern in die erste.</p>
    {names.map((name, i) => <input key={i} className="input" aria-label={`Kategorie ${i + 1}`} maxLength={30} value={name} onChange={(e) => setNames(names.map((n, j) => j === i ? e.target.value : n))} />)}
    <input className="input" aria-label="Neue Kategorie" maxLength={30} placeholder="Neue Kategorie" value={fresh} onChange={(e) => setFresh(e.target.value)} />
  </Dialog>;
}

export function SoundboardPage(): ReactNode {
  const { library, setLibrary, playing, playSound, stopSounds, attempt, settings, change, go } = useStore();
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<Sound | null>(null);
  const [categories, setCategories] = useState(false);
  const current = library.categories.includes(category) ? category : '';
  const shown = library.sounds.filter((s) => !current || s.category === current);
  const add = (): void => void attempt(call('sounds:import', current || library.categories[0]!)).then(async (l) => setLibrary(l ?? await call('sounds:get')));

  return <div className="page-flow">
    <header className="page-head">
      <div><h1>Soundboard</h1></div>
      <div className="actions">
        <Button disabled={!playing.size} onClick={stopSounds}><CircleStop size={16} />Alles stoppen</Button>
        <Button variant="primary" onClick={add}><Plus size={16} />Sounds hinzufügen</Button>
      </div>
    </header>
    <div className="toolbar">
      <Tabs label="Kategorie" value={current} onChange={setCategory} options={[{ value: '', label: 'Alle' }, ...library.categories.map((c) => ({ value: c, label: c }))]} />
      <Button variant="ghost" onClick={() => setCategories(true)}><Pencil size={15} />Kategorien</Button>
      <span className="grow" />
      <Volume2 size={18} /><Slider label="Gesamtlautstärke" min={0} max={1} step={0.01} value={settings.soundboard.volume} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => change((s) => { s.soundboard.volume = v; })} />
      <IconButton label="Soundboard-Einstellungen" onClick={() => go('settings', 'soundboard')}><SlidersHorizontal size={18} /></IconButton>
    </div>
    {shown.length ? <div className="pads">{shown.map((s) => <div key={s.id} className={`pad ${playing.has(s.id) ? 'playing' : ''}`}>
      <button type="button" className="pad-hit" onClick={() => playSound(s.id)}><b>{s.name}</b><small>{s.hotkey ? prettyKey(s.hotkey) : s.category}</small></button>
      <IconButton label={`${s.name} bearbeiten`} onClick={() => setEditing(s)}><Pencil size={15} /></IconButton>
    </div>)}</div>
      : <Empty title="Noch keine Sounds" text="Füge MP3-, WAV-, OGG-, M4A- oder FLAC-Dateien hinzu. Verwende nur Klänge, die du nutzen darfst."><Button variant="primary" onClick={add}>Sounds hinzufügen</Button></Empty>}
    {editing && <SoundDialog sound={editing} onClose={() => setEditing(null)} />}
    {categories && <CategoryDialog onClose={() => setCategories(false)} />}
  </div>;
}
