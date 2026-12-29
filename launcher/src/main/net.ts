import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const USER_AGENT = 'nachtfalk-client/1.1.0';

export class HttpError extends Error {
  constructor(readonly status: number, readonly body: string, url: string) {
    super(`HTTP ${status} von ${new URL(url).host}`);
  }
  json<T>(): T | undefined {
    try { return JSON.parse(this.body) as T; } catch { return undefined; }
  }
}

export async function request(url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { 'User-Agent': USER_AGENT, ...(init.headers as Record<string, string>) },
      signal: init.signal ?? AbortSignal.timeout(20_000),
    });
  } catch (cause) {
    throw new Error(`Keine Verbindung zu ${new URL(url).host}.`, { cause });
  }
  if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ''), url);
  return res;
}

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  return (await request(url, init)).json() as Promise<T>;
}

export interface Download {
  url: string;
  path: string;
  size?: number;
  hash?: { algorithm: 'sha1' | 'sha512'; value: string };
}

async function isPresent(d: Download): Promise<boolean> {
  const info = await stat(d.path).catch(() => null);
  return !!info?.isFile() && info.size > 0 && (d.size === undefined || info.size === d.size);
}

async function downloadOnce(d: Download, signal: AbortSignal | undefined, onBytes: (n: number) => void): Promise<void> {
  // Bricht ab, wenn 30 Sekunden lang keine Daten kommen, statt eine feste Gesamtzeit zu erzwingen.
  const stall = new AbortController();
  let timer = setTimeout(() => stall.abort(), 30_000);
  const signals = [stall.signal, ...(signal ? [signal] : [])];
  const tmp = `${d.path}.part`;
  try {
    const res = await fetch(d.url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.any(signals) });
    if (!res.ok || !res.body) throw new HttpError(res.status, '', d.url);
    await mkdir(dirname(d.path), { recursive: true });
    const hash = d.hash && createHash(d.hash.algorithm);
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        clearTimeout(timer);
        timer = setTimeout(() => stall.abort(), 30_000);
        hash?.update(chunk);
        onBytes(chunk.length);
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body as never), meter, createWriteStream(tmp));
    if (hash && d.hash && hash.digest('hex') !== d.hash.value.toLowerCase()) {
      throw new Error(`Prüfsumme stimmt nicht: ${d.url}`);
    }
    await rename(tmp, d.path);
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Lädt fehlende Dateien parallel, prüft Hashes und versucht es bei Fehlern bis zu dreimal. */
export async function downloadAll(
  downloads: Download[],
  options: { concurrency?: number; signal?: AbortSignal; onProgress?: (done: number, total: number, bytes: number) => void } = {},
): Promise<void> {
  const unique = [...new Map(downloads.map((d) => [d.path, d])).values()];
  let next = 0, done = 0, bytes = 0;
  let failed = false;
  const worker = async (): Promise<void> => {
    while (next < unique.length && !failed) {
      options.signal?.throwIfAborted();
      const d = unique[next++]!;
      if (!(await isPresent(d))) {
        for (let attempt = 1; ; attempt++) {
          try {
            await downloadOnce(d, options.signal, (n) => { bytes += n; });
            break;
          } catch (error) {
            if (options.signal?.aborted || attempt >= 3) { failed = true; throw error; }
            await new Promise((r) => setTimeout(r, attempt * 500));
          }
        }
      }
      options.onProgress?.(++done, unique.length, bytes);
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency ?? 12, unique.length) }, worker));
}
