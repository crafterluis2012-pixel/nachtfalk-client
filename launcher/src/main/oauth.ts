import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { request } from './net';

export interface TokenSet { access_token: string; refresh_token?: string; expires_in: number }

const page = (title: string, text: string): string => `<!doctype html><html lang="de"><meta charset="utf-8"><title>${title}</title>
<style>body{margin:0;height:100vh;display:grid;place-content:center;gap:12px;background:#0d1412;color:#e9efe9;font:18px/1.5 "Segoe UI",sans-serif;padding:24px}h1{margin:0;color:#f2a93b;font-size:32px}p{margin:0;max-width:44ch}</style>
<h1>${title}</h1><p>${text}</p></html>`;

export const pkce = (): { verifier: string; challenge: string } => {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

const same = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function listen(server: Server, port: number): Promise<number> {
  const attempt = (p: number): Promise<number> => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(p, '127.0.0.1', () => { server.off('error', reject); resolve((server.address() as AddressInfo).port); });
  });
  return attempt(port).catch(() => attempt(0));
}

/**
 * OAuth 2.0 mit PKCE über den Systembrowser (RFC 8252).
 * Der Client sieht dabei nie ein Passwort: Der Anbieter schickt nur einen Einmal-Code an 127.0.0.1 zurück.
 */
export async function authorize(options: {
  authorizeUrl: string; tokenUrl: string; clientId: string; scope: string;
  redirectHost: string; redirectPath: string; port: number;
  extra?: Record<string, string>; openUrl: (url: string) => void | Promise<void>; signal: AbortSignal;
}): Promise<TokenSet> {
  const { verifier, challenge } = pkce();
  const state = randomBytes(24).toString('base64url');
  let settle!: { resolve: (code: string) => void; reject: (error: Error) => void };
  const received = new Promise<string>((resolve, reject) => { settle = { resolve, reject }; });
  received.catch(() => undefined);

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const respond = (status: number, title: string, text: string): void => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', Connection: 'close' });
      res.end(page(title, text));
    };
    const code = url.searchParams.get('code');
    const error = url.searchParams.get('error');
    if (url.pathname !== options.redirectPath || (!code && !error) || !same(url.searchParams.get('state') ?? '', state)) {
      return respond(404, 'Nicht gefunden', 'Diese Adresse gehört zu keiner laufenden Anmeldung.');
    }
    if (error) {
      respond(200, 'Anmeldung abgebrochen', 'Du kannst dieses Fenster schließen.');
      settle.reject(new Error(error === 'access_denied' ? 'Anmeldung abgebrochen.'
        : `Der Anbieter hat die Anmeldung abgelehnt (${(url.searchParams.get('error_description') ?? error).slice(0, 200)}).`));
    } else {
      respond(200, 'Anmeldung erledigt', 'Du kannst dieses Fenster schließen und zum Nachtfalk Client zurückkehren.');
      settle.resolve(code!);
    }
  });

  const abort = (): void => settle.reject(new Error('Anmeldung abgebrochen.'));
  options.signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => settle.reject(new Error('Die Anmeldung hat zu lange gedauert.')), 5 * 60_000);
  try {
    const port = await listen(server, options.port);
    const redirectUri = `http://${options.redirectHost}:${port}${options.redirectPath === '/' ? '' : options.redirectPath}`;
    const query = new URLSearchParams({
      client_id: options.clientId, response_type: 'code', redirect_uri: redirectUri, scope: options.scope,
      state, code_challenge: challenge, code_challenge_method: 'S256', ...options.extra,
    });
    await options.openUrl(`${options.authorizeUrl}?${query}`);
    const code = await received;
    return await tokenRequest(options.tokenUrl, {
      client_id: options.clientId, grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier,
    });
  } finally {
    clearTimeout(timer);
    options.signal.removeEventListener('abort', abort);
    server.close();
  }
}

export async function tokenRequest(url: string, body: Record<string, string>): Promise<TokenSet> {
  const res = await request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  return res.json() as Promise<TokenSet>;
}
