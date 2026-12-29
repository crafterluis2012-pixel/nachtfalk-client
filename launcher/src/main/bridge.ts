import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { writeJson } from './store';

export interface BridgeHandlers {
  state: () => unknown;
  playSound: (id: string) => boolean;
  stopSounds: () => void;
  spotify: (action: 'play' | 'pause' | 'next' | 'previous') => Promise<void>;
  openBrowser: () => void;
}

/**
 * Lokale Verbindung zwischen Launcher und Ingame-Mod. Lauscht nur auf 127.0.0.1 und verlangt einen Zufallsschlüssel,
 * der bei jedem Start neu entsteht. Webseiten kommen nicht heran: Anfragen mit Origin-Kopfzeile werden abgewiesen.
 */
export class Bridge {
  private readonly token = randomBytes(32).toString('hex');
  private server?: Server;
  private port = 0;
  constructor(private handlers: BridgeHandlers) {}

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve, reject) => { this.server!.once('error', reject).listen(0, '127.0.0.1', resolve); });
    this.port = (this.server.address() as AddressInfo).port;
  }
  stop(): void { this.server?.close(); }

  /** Hinterlegt Adresse und Schlüssel im Spielordner; die Mod liest sie von dort. */
  writeFile(gameDir: string): void { writeJson(join(gameDir, 'config', 'nachtfalk-bridge.json'), { port: this.port, token: this.token }); }

  private authorized(req: IncomingMessage): boolean {
    const given = Buffer.from(req.headers.authorization ?? '');
    const wanted = Buffer.from(`Bearer ${this.token}`);
    return !req.headers.origin && req.headers.host === `127.0.0.1:${this.port}` && given.length === wanted.length && timingSafeEqual(given, wanted);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number, body: unknown): void => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!this.authorized(req)) return reply(403, { error: 'Zugriff verweigert' });
    try {
      const route = `${req.method} ${req.url}`;
      if (route === 'GET /state') return reply(200, this.handlers.state());
      if (route === 'POST /sound/stop') { this.handlers.stopSounds(); return reply(200, { ok: true }); }
      if (route === 'POST /browser') { this.handlers.openBrowser(); return reply(200, { ok: true }); }
      const sound = /^POST \/sound\/([\w-]{1,64})$/.exec(route);
      if (sound) return this.handlers.playSound(sound[1]!) ? reply(200, { ok: true }) : reply(404, { error: 'Sound nicht gefunden' });
      const spotify = /^POST \/spotify\/(play|pause|next|previous)$/.exec(route);
      if (spotify) { await this.handlers.spotify(spotify[1] as 'play'); return reply(200, { ok: true }); }
      reply(404, { error: 'Unbekannt' });
    } catch (error) {
      reply(502, { error: error instanceof Error ? error.message : 'Fehler' });
    }
  }
}
