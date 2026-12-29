import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from '../shared/types';
import { getJson } from './net';

const EVERY_MS = 4 * 3600_000;

export interface UpdateDeps {
  /** "benutzer/repo" auf GitHub; leer = keine Suche nach Updates. */
  repo: string;
  /** Solange das Spiel läuft oder vorbereitet wird, darf der Launcher nicht neu starten. */
  busy: () => boolean;
  openExternal: (url: string) => Promise<void>;
  onState: (state: UpdateState) => void;
  onFound: (version: string) => void;
}

/**
 * Sucht neue Versionen und installiert sie erst auf Knopfdruck.
 * Selbst installieren geht unter Windows (Setup) und Linux (AppImage). Unter macOS verlangt Apple dafür eine bezahlte Signatur,
 * und das Linux-Archiv weiß nicht, wo es liegt. Dort öffnet der Knopf die Download-Seite.
 */
export class Updates {
  state: UpdateState = { status: 'none' };
  private readonly automatic = app.isPackaged && (process.platform === 'win32' || (process.platform === 'linux' && !!process.env['APPIMAGE']));

  constructor(private deps: UpdateDeps) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.logger = null;
    autoUpdater.on('error', () => undefined); // Fehler kommen schon über die Promises an.
    autoUpdater.on('download-progress', (p) => { if (this.state.status === 'downloading') this.set({ ...this.state, progress: p.percent / 100 }); });
  }

  start(): void {
    void this.check();
    setInterval(() => void this.check(), EVERY_MS).unref();
  }

  /** Lädt das gefundene Update, prüft seine Prüfsumme und startet den Launcher neu. */
  async install(): Promise<void> {
    const found = this.state;
    if (found.status !== 'available') return;
    if (!found.automatic) return this.deps.openExternal(found.url!);
    if (this.deps.busy()) throw new Error('Beende zuerst Minecraft. Der Launcher startet für das Update neu.');
    this.set({ ...found, status: 'downloading', progress: 0 });
    try {
      await autoUpdater.downloadUpdate();
    } catch {
      this.set(found);
      throw new Error('Das Update konnte nicht geladen werden. Prüfe deine Internetverbindung und versuche es noch einmal.');
    }
    if (this.deps.busy()) {
      this.set(found);
      throw new Error('Beende zuerst Minecraft und klicke dann noch einmal auf Update.');
    }
    this.set({ ...found, status: 'restarting' });
    autoUpdater.quitAndInstall(true, true);
  }

  private async check(): Promise<void> {
    if (this.state.status !== 'none' && this.state.status !== 'available') return;
    const found = await this.find().catch(() => undefined);
    if (!found || found.version === this.state.version) return;
    this.set(found);
    this.deps.onFound(found.version!);
  }

  private async find(): Promise<UpdateState | undefined> {
    if (this.automatic) {
      try {
        const result = await autoUpdater.checkForUpdates();
        return result?.isUpdateAvailable ? { status: 'available', automatic: true, version: result.updateInfo.version } : undefined;
      } catch { /* Dann wenigstens den Weg über die Download-Seite anbieten. */ }
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(this.deps.repo)) return undefined;
    const release = await getJson<{ tag_name: string; html_url: string }>(`https://api.github.com/repos/${this.deps.repo}/releases/latest`);
    const version = release.tag_name.replace(/^v/, '');
    return version.localeCompare(app.getVersion(), undefined, { numeric: true }) > 0
      ? { status: 'available', automatic: false, version, url: release.html_url } : undefined;
  }

  private set(state: UpdateState): void { this.state = state; this.deps.onState(state); }
}
