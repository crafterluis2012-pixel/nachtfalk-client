import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { CircleCheck, CircleX, ExternalLink } from 'lucide-react';
import type { Creator, CreatorResult, CreatorState } from '../../shared/types';
import { call, useStore } from '../state';
import { Button, Dialog, Empty } from '../ui/controls';

export function Avatar({ creator, size }: { creator: Creator; size: number }): ReactNode {
  const [broken, setBroken] = useState(false);
  return creator.avatarUrl && !broken
    ? <img className="avatar" src={creator.avatarUrl} alt="" width={size} height={size} onError={() => setBroken(true)} />
    : <span className="avatar" style={{ width: size, height: size, background: creator.color, fontSize: size * 0.42 }}>{creator.name.slice(0, 1).toUpperCase()}</span>;
}

export function CreatorsPage(): ReactNode {
  const { attempt } = useStore();
  const [state, setState] = useState<CreatorState>({});
  const [creators, setCreators] = useState<Creator[]>();
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<CreatorResult>();
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<Creator | null>(null);

  const load = useCallback(() => {
    setError('');
    void call('creators:state').then(setState);
    call('creators:list').then(setCreators).catch((e: unknown) => { setCreators([]); setError(e instanceof Error ? e.message : String(e)); });
  }, []);
  useEffect(load, [load]);

  const redeem = async (value: string): Promise<void> => {
    setBusy(true);
    setResult(undefined);
    try {
      const res = await call('creators:redeem', value);
      setResult(res);
      if (res.valid) { setCode(''); load(); }
    } catch (e) {
      setResult({ valid: false, reason: e instanceof Error ? e.message : String(e) });
    } finally { setBusy(false); }
  };

  return <div className="page-flow">
    <header className="page-head"><div><h1>Creator</h1><p>Mit einem Code zeigst du, wen du unterstützt. Das kostet nichts.</p></div></header>
    <form className="code-form" onSubmit={(e) => { e.preventDefault(); void redeem(code); }}>
      <input className="input code" aria-label="Creator-Code" placeholder="CODE" maxLength={20} spellCheck={false} value={code} onChange={(e) => { setCode(e.target.value.toUpperCase()); setResult(undefined); }} />
      <Button type="submit" variant="primary" busy={busy} disabled={!code.trim()}>Code einlösen</Button>
      <div className="code-result" aria-live="polite">
        {result?.valid === true && <span className="ok"><CircleCheck size={18} />Gültig: Du unterstützt jetzt {result.creator.name}.</span>}
        {result?.valid === false && <span className="bad"><CircleX size={18} />{result.reason}</span>}
      </div>
    </form>
    {state.creator && <section className="supporting"><Avatar creator={state.creator} size={48} /><div className="grow"><small>Aktiver Code: {state.code}</small><b>{state.creator.name}</b></div>
      <Button variant="ghost" onClick={() => void attempt(call('creators:clear')).then(() => { setResult(undefined); load(); })}>Code entfernen</Button></section>}
    {error ? <Empty title="Creator-Liste nicht verfügbar" text={error}><Button onClick={load}>Erneut versuchen</Button></Empty>
      : !creators ? <p className="hint"><span className="spinner" /> Wird geladen</p>
        : creators.length ? <div className="creators">{creators.map((c) => <button type="button" key={c.code} className="creator" style={{ '--tint': c.color } as React.CSSProperties} onClick={() => setProfile(c)}>
          <Avatar creator={c} size={56} /><b>{c.name}</b><small>{c.supporters === undefined ? `Code ${c.code}` : c.supporters === 1 ? '1 Unterstützer' : `${c.supporters} Unterstützer`}</small></button>)}</div>
          : <Empty title="Noch keine Creator" text="Sobald im Admin-Bereich Creator angelegt sind, erscheinen sie hier." />}
    {profile && <Dialog title={profile.name} onClose={() => setProfile(null)} actions={<><Button variant="ghost" onClick={() => setProfile(null)}>Schließen</Button>
      <Button variant="primary" disabled={state.code === profile.code} onClick={() => { void redeem(profile.code); setProfile(null); }}>{state.code === profile.code ? 'Wird unterstützt' : `Code ${profile.code} nutzen`}</Button></>}>
      <div className="creator-profile"><Avatar creator={profile} size={88} /><p>{profile.bio || 'Dieser Creator hat noch keine Beschreibung.'}</p></div>
      <div className="actions">{profile.links.map((l) => <Button key={l.url} onClick={() => void attempt(call('app:openExternal', l.url))}><ExternalLink size={15} />{l.label}</Button>)}</div>
    </Dialog>}
  </div>;
}
