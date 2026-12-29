import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Globe, House, Plus, RotateCw, Settings as Gear, X } from 'lucide-react';
import type { BrowserState } from '../../shared/types';
import { call, listen, useStore } from '../state';
import { Button, IconButton } from '../ui/controls';
import { Toasts } from '../ui/Toasts';

export function BrowserPage(): ReactNode {
  const { attempt, overlays, go } = useStore();
  const [state, setState] = useState<BrowserState>({ tabs: [], activeId: null });
  const [draft, setDraft] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const tab = state.tabs.find((t) => t.id === state.activeId);

  useEffect(() => {
    void call('browser:state').then(setState);
    return listen('browser:state', setState);
  }, []);
  // Die Webseite ist eine eigene Ansicht über dem Fenster; ihre Lage folgt diesem Element.
  useLayoutEffect(() => {
    const place = (): void => {
      const r = area.current?.getBoundingClientRect();
      void call('browser:show', !overlays && r && r.width > 0 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(area.current!);
    // Nach der Seitenanimation sitzt das Element an seinem endgültigen Platz.
    const timer = setTimeout(place, 350);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [overlays]);
  useEffect(() => () => { void call('browser:show', null); }, []);

  const act = (action: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'external') => (): void => void attempt(call('browser:action', action));
  return <div className="browser">
    <div className="browser-tabs" role="tablist" aria-label="Tabs">
      {state.tabs.map((t) => <div key={t.id} role="tab" tabIndex={0} aria-selected={t.id === state.activeId} title={t.title}
        onClick={() => void call('browser:select', t.id)} onKeyDown={(e) => { if (e.key === 'Enter') void call('browser:select', t.id); }}
        onAuxClick={(e) => { if (e.button === 1) void call('browser:close', t.id); }}>
        {t.loading ? <span className="spinner" /> : t.favicon ? <img src={t.favicon} alt="" /> : <Globe size={14} />}
        <span>{t.title}</span>
        <IconButton label="Tab schließen" onClick={(e) => { e.stopPropagation(); void call('browser:close', t.id); }}><X size={13} /></IconButton>
      </div>)}
      <IconButton label="Neuer Tab" onClick={() => void attempt(call('browser:open'))}><Plus size={17} /></IconButton>
    </div>
    <div className="browser-bar">
      <IconButton label="Zurück" disabled={!tab?.canGoBack} onClick={act('back')}><ArrowLeft size={18} /></IconButton>
      <IconButton label="Vor" disabled={!tab?.canGoForward} onClick={act('forward')}><ArrowRight size={18} /></IconButton>
      <IconButton label={tab?.loading ? 'Laden abbrechen' : 'Aktualisieren'} disabled={!tab} onClick={act(tab?.loading ? 'stop' : 'reload')}>{tab?.loading ? <X size={18} /> : <RotateCw size={17} />}</IconButton>
      <IconButton label="Startseite" disabled={!tab} onClick={act('home')}><House size={17} /></IconButton>
      <input className="input address" aria-label="Adresse oder Suche" spellCheck={false} placeholder="Suchen oder Adresse eingeben" value={draft ?? tab?.url ?? ''}
        onFocus={(e) => { setDraft(tab?.url ?? ''); e.target.select(); }} onBlur={() => setDraft(null)} onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && draft?.trim()) { void attempt(call('browser:navigate', draft)); e.currentTarget.blur(); }
          if (e.key === 'Escape') e.currentTarget.blur();
        }} />
      <IconButton label="Im Systembrowser öffnen" disabled={!tab} onClick={act('external')}><ExternalLink size={17} /></IconButton>
      <IconButton label="Browser-Einstellungen" onClick={() => go('settings', 'browser')}><Gear size={17} /></IconButton>
    </div>
    <Toasts inline />
    <div className="browser-view" ref={area}>
      {tab?.error && <div className="empty"><h3>Seite nicht erreichbar</h3><p>{tab.error}</p><Button variant="primary" onClick={act('reload')}>Erneut versuchen</Button></div>}
    </div>
  </div>;
}
