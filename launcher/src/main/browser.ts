import { session, shell, WebContentsView, type BaseWindow, type Rectangle, type Session, type WebContents } from 'electron';
import type { BrowserState, BrowserTab, Notice, Settings } from '../shared/types';
import { isWebUrl, resolveInput } from './address';
import { dataPath, readJson, writeJson } from './store';

const PARTITION = 'persist:browser';
/** Google sperrt Anmeldungen in eingebetteten Browsern. Das umgehen wir nicht, sondern bieten den Systembrowser an. */
const BLOCKS_EMBEDDED_LOGIN = /^https:\/\/accounts\.google\.com\//i;
const WEB_PREFERENCES = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } as const;

interface Tab { id: number; view: WebContentsView; favicon?: string; error?: string }

export class Browser {
  private tabs: Tab[] = [];
  private activeId: number | null = null;
  private nextId = 1;
  private bounds: Rectangle | null = null;
  private fullscreen = false;
  private closing = false;
  private readonly session: Session;

  constructor(
    private window: BaseWindow, private settings: () => Settings['browser'],
    private onState: (state: BrowserState) => void, private notify: (notice: Notice) => void,
  ) {
    this.session = session.fromPartition(PARTITION);
    const allowed = (permission: string): boolean =>
      permission === 'fullscreen' || permission === 'clipboard-sanitized-write' || (permission === 'notifications' && this.settings().allowNotifications);
    this.session.setPermissionRequestHandler((_wc, permission, done) => done(allowed(permission)));
    this.session.setPermissionCheckHandler((_wc, permission) => allowed(permission));
    this.session.on('will-download', (_event, item) => {
      item.once('done', (_e, result) => {
        if (result === 'completed') this.notify({ kind: 'success', title: 'Download fertig', text: item.getFilename() });
        else if (result === 'interrupted') this.notify({ kind: 'error', title: 'Download abgebrochen', text: item.getFilename() });
      });
    });
  }

  get state(): BrowserState {
    return {
      activeId: this.activeId,
      tabs: this.tabs.map((t): BrowserTab => {
        const wc = t.view.webContents;
        return {
          id: t.id, title: wc.getTitle() || 'Neuer Tab', url: wc.getURL(), loading: wc.isLoading(), favicon: t.favicon, error: t.error,
          canGoBack: wc.navigationHistory.canGoBack(), canGoForward: wc.navigationHistory.canGoForward(),
        };
      }),
    };
  }

  /** Zeigt den aktiven Tab an der übergebenen Stelle; null blendet den Browser aus. */
  show(bounds: Rectangle | null): void {
    this.bounds = bounds;
    if (bounds && !this.tabs.length) this.restore();
    this.layout();
  }

  open(input?: string): void {
    const view = new WebContentsView({ webPreferences: WEB_PREFERENCES });
    view.setBackgroundColor('#ffffff');
    const tab: Tab = { id: this.nextId++, view };
    this.tabs.push(tab);
    this.wire(tab);
    this.window.contentView.addChildView(view);
    this.select(tab.id);
    this.load(tab, input ? resolveInput(input, this.settings().searchEngine) : this.settings().homepage);
  }

  navigate(input: string): void {
    const tab = this.active;
    if (!input.trim()) return;
    if (tab) this.load(tab, resolveInput(input, this.settings().searchEngine));
    else this.open(input);
  }

  action(action: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'external'): void {
    const tab = this.active;
    if (!tab) return;
    const wc = tab.view.webContents;
    if (action === 'back') wc.navigationHistory.goBack();
    else if (action === 'forward') wc.navigationHistory.goForward();
    else if (action === 'reload') wc.reload();
    else if (action === 'stop') wc.stop();
    else if (action === 'home') this.load(tab, this.settings().homepage);
    else if (isWebUrl(wc.getURL())) void shell.openExternal(wc.getURL());
  }

  select(id: number): void {
    if (!this.tabs.some((t) => t.id === id)) return;
    this.activeId = id;
    this.layout();
    this.changed();
  }

  close(id: number): void {
    const index = this.tabs.findIndex((t) => t.id === id);
    if (index < 0) return;
    const [tab] = this.tabs.splice(index, 1);
    this.window.contentView.removeChildView(tab!.view);
    tab!.view.webContents.close();
    if (this.activeId === id) this.activeId = (this.tabs[index] ?? this.tabs[index - 1])?.id ?? null;
    if (!this.tabs.length && this.bounds) this.open();
    this.layout();
    this.changed();
  }

  async clearData(): Promise<void> {
    await this.session.clearStorageData();
    await this.session.clearCache();
  }

  async shutdown(): Promise<void> {
    this.closing = true;
    if (this.settings().clearOnExit) {
      writeJson(dataPath('browser.json'), { tabs: [] });
      await this.clearData();
    }
  }

  private get active(): Tab | undefined { return this.tabs.find((t) => t.id === this.activeId); }

  private restore(): void {
    const saved = this.settings().restoreTabs ? readJson<{ tabs: string[] }>(dataPath('browser.json'), { tabs: [] }).tabs.filter(isWebUrl).slice(0, 12) : [];
    if (saved.length) for (const url of saved) this.open(url);
    else this.open();
  }

  private load(tab: Tab, url: string): void {
    tab.error = undefined;
    // Fehler meldet das Ereignis did-fail-load; das Promise würde sie nur doppelt melden.
    tab.view.webContents.loadURL(url).catch(() => undefined);
  }

  private wire(tab: Tab): void {
    const wc = tab.view.webContents;
    for (const event of ['did-start-loading', 'did-stop-loading', 'did-navigate-in-page', 'page-title-updated'] as const) {
      wc.on(event as 'did-stop-loading', () => this.changed());
    }
    wc.on('did-navigate', (_e, url) => {
      tab.error = undefined;
      tab.favicon = undefined;
      if (BLOCKS_EMBEDDED_LOGIN.test(url)) {
        this.notify({ kind: 'info', title: 'Google-Anmeldung', text: 'Google erlaubt Anmeldungen meist nur im normalen Browser. Mit dem Pfeil-Symbol neben der Adressleiste öffnest du die Seite dort.' });
      }
      this.changed();
    });
    wc.on('page-favicon-updated', (_e, icons) => { tab.favicon = icons.find((i) => i.startsWith('https:') || i.startsWith('data:image/')); this.changed(); });
    wc.on('did-fail-load', (_e, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: durch neue Navigation ersetzt
      tab.error = `Die Seite konnte nicht geladen werden (${description}).`;
      this.layout();
      this.changed();
    });
    wc.on('render-process-gone', () => { tab.error = 'Die Seite ist abgestürzt. Lade sie neu.'; this.layout(); this.changed(); });
    wc.on('enter-html-full-screen', () => { this.fullscreen = true; this.window.setFullScreen(true); this.layout(); });
    wc.on('leave-html-full-screen', () => { this.fullscreen = false; this.window.setFullScreen(false); this.layout(); });
    this.guard(wc);
  }

  private guard(wc: WebContents): void {
    wc.on('will-navigate', (event) => { if (!isWebUrl(event.url)) event.preventDefault(); });
    wc.setWindowOpenHandler(({ url, disposition }) => {
      // Echte Pop-ups bleiben Fenster, weil Anmeldefenster ihre Verbindung zur Seite brauchen.
      if (disposition === 'new-window' && (isWebUrl(url) || url === 'about:blank')) {
        return { action: 'allow', overrideBrowserWindowOptions: { parent: undefined, autoHideMenuBar: true, width: 520, height: 700, webPreferences: WEB_PREFERENCES } };
      }
      if (isWebUrl(url)) this.open(url);
      return { action: 'deny' };
    });
    wc.on('did-create-window', (popup) => {
      this.guard(popup.webContents);
      // Die echte Adresse steht im Titel, damit man sieht, wo man sich anmeldet.
      const showHost = (): void => { try { popup.setTitle(new URL(popup.webContents.getURL()).host); } catch { /* leere Seite */ } };
      popup.on('page-title-updated', (e) => { e.preventDefault(); showHost(); });
      popup.webContents.on('did-navigate', showHost);
    });
  }

  private layout(): void {
    for (const tab of this.tabs) {
      const visible = !!this.bounds && tab.id === this.activeId && !tab.error;
      tab.view.setVisible(visible);
      if (!visible || !this.bounds) continue;
      const { width, height } = this.window.getContentBounds();
      tab.view.setBounds(this.fullscreen ? { x: 0, y: 0, width, height } : this.bounds);
    }
  }

  private changed(): void {
    if (this.closing) return;
    const state = this.state;
    writeJson(dataPath('browser.json'), { tabs: state.tabs.map((t) => t.url).filter(isWebUrl) });
    this.onState(state);
  }
}
