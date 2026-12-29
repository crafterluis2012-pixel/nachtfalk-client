import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Download, FilePlus2, Gauge, Package, Search, Trash2 } from 'lucide-react';
import type { ContentKind, InstalledContent, ModrinthHit } from '../../shared/types';
import { call, useStore } from '../state';
import { Button, Confirm, Empty, IconButton, Tabs, Toggle } from '../ui/controls';

const KINDS: { value: ContentKind; label: string }[] = [{ value: 'mod', label: 'Mods' }, { value: 'resourcepack', label: 'Ressourcenpakete' }, { value: 'shader', label: 'Shader' }];
const compact = new Intl.NumberFormat('de', { notation: 'compact', maximumFractionDigits: 1 });

export function ModsPage(): ReactNode {
  const { activeProfile: profile, attempt, toast, settings, game } = useStore();
  const [kind, setKind] = useState<ContentKind>('mod');
  const [view, setView] = useState<'installed' | 'discover'>('installed');
  const [items, setItems] = useState<InstalledContent[]>([]);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ModrinthHit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<InstalledContent | null>(null);
  const requestId = useRef(0);
  const locked = game.status !== 'idle' && game.profileId === profile.id;
  const noLoader = kind === 'mod' && profile.loader === 'vanilla';

  const reload = useCallback(async () => {
    const list = await attempt(call('content:list', profile.id, kind));
    if (list) setItems(list);
  }, [attempt, profile.id, kind]);
  useEffect(() => { void reload(); }, [reload]);

  const search = useCallback(async (offset: number) => {
    const id = ++requestId.current;
    setLoading(true);
    const res = await attempt(call('content:search', profile.id, kind, query.trim(), offset));
    if (id !== requestId.current) return; // eine neuere Suche läuft schon
    setLoading(false);
    if (res) { setHits((old) => offset ? [...old, ...res.hits] : res.hits); setTotal(res.total); }
  }, [attempt, profile.id, profile.mcVersion, kind, query]);
  useEffect(() => {
    if (view !== 'discover' || noLoader) return;
    const timer = setTimeout(() => void search(0), 300);
    return () => clearTimeout(timer);
  }, [view, search, noLoader]);

  const run = async (key: string, work: () => Promise<void>): Promise<void> => {
    setBusy((s) => new Set(s).add(key));
    try { await work(); } finally { setBusy((s) => { const next = new Set(s); next.delete(key); return next; }); }
    await reload();
  };
  const install = (hit: ModrinthHit): void => void run(hit.id, async () => {
    const files = await attempt(call('content:install', profile.id, kind, hit.id));
    if (files && settings.notifications.downloads) toast({ kind: 'success', title: `${hit.title} installiert`, text: files.length > 1 ? `Dazu kamen ${files.length - 1} benötigte Dateien.` : undefined });
  });
  const performance = (): void => void run('performance', async () => {
    const res = await attempt(call('content:performancePack', profile.id));
    if (res) toast({ kind: res.installed.length ? 'success' : 'error', title: `${res.installed.length} Leistungs-Mods installiert`, text: res.missing.length ? `Nicht verfügbar für ${profile.mcVersion}: ${res.missing.join(', ')}` : undefined });
  });
  const installed = new Set(items.map((i) => i.projectId));

  return <div className="page-flow">
    <header className="page-head">
      <div><h1>Mods und Pakete</h1><p>Für „{profile.name}“, Minecraft {profile.mcVersion}</p></div>
      <div className="actions">
        {kind === 'mod' && <Button busy={busy.has('performance')} disabled={noLoader || locked} onClick={performance}><Gauge size={16} />Leistungspaket</Button>}
        <Button disabled={noLoader || locked} onClick={() => void attempt(call('content:addFiles', profile.id, kind)).then(reload)}><FilePlus2 size={16} />Datei hinzufügen</Button>
      </div>
    </header>
    <div className="toolbar">
      <Tabs label="Inhalt" value={kind} options={KINDS} onChange={(k) => { setKind(k); setItems([]); setHits([]); }} />
      <Tabs label="Ansicht" value={view} options={[{ value: 'installed', label: `Installiert (${items.length})` }, { value: 'discover', label: 'Auf Modrinth suchen' }]} onChange={setView} />
    </div>
    {noLoader ? <Empty title="Dieses Profil läuft ohne Mods" text="Stelle es unter „Profile“ auf Fabric um, dann kannst du hier Mods installieren." />
      : view === 'installed' ? (items.length ? <ul className="content-list">{items.map((item) => <li key={item.file} className={item.enabled ? '' : 'off'}>
        <Package size={22} strokeWidth={1.5} />
        <div className="grow"><b>{item.name}</b> <small>{item.version}</small>{item.description && <p>{item.description}</p>}</div>
        <Toggle label={`${item.name} aktiv`} checked={item.enabled} disabled={locked} onChange={(v) => void attempt(call('content:toggle', profile.id, kind, item.file, v)).then(reload)} />
        <IconButton label={`${item.name} entfernen`} disabled={locked || item.builtin} onClick={() => setRemoving(item)}><Trash2 size={17} /></IconButton>
      </li>)}</ul> : <Empty title="Noch nichts installiert" text="Suche auf Modrinth oder füge eine eigene Datei hinzu."><Button variant="primary" onClick={() => setView('discover')}>Auf Modrinth suchen</Button></Empty>)
      : <>
        <label className="search"><Search size={18} /><input autoFocus type="search" placeholder={`${KINDS.find((k) => k.value === kind)!.label} suchen`} value={query} onChange={(e) => setQuery(e.target.value)} />{loading && <span className="spinner" />}</label>
        <ul className="content-list">{hits.map((hit) => <li key={hit.id}>
          {hit.icon ? <img src={hit.icon} alt="" loading="lazy" /> : <Package size={40} strokeWidth={1} />}
          <div className="grow"><b>{hit.title}</b> <small>von {hit.author}, {compact.format(hit.downloads)} Downloads</small><p>{hit.description}</p></div>
          <Button variant="ghost" onClick={() => void attempt(call('app:openExternal', `https://modrinth.com/project/${hit.slug}`))}>Details</Button>
          {installed.has(hit.id) ? <Button disabled><Check size={16} />Installiert</Button> : <Button variant="primary" busy={busy.has(hit.id)} disabled={locked} onClick={() => install(hit)}><Download size={16} />Installieren</Button>}
        </li>)}</ul>
        {!loading && !hits.length && <Empty title="Keine Treffer" text={`Dafür gibt es nichts für Minecraft ${profile.mcVersion}.`} />}
        {hits.length > 0 && hits.length < total && <Button className="more" busy={loading} onClick={() => void search(hits.length)}>Mehr laden</Button>}
      </>}
    {removing && <Confirm title="Entfernen?" text={`„${removing.name}“ wird aus diesem Profil gelöscht.`} action="Entfernen" onClose={() => setRemoving(null)}
      onConfirm={() => void attempt(call('content:remove', profile.id, kind, removing.file)).then(reload)} />}
  </div>;
}
