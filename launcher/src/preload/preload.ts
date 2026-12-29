import { contextBridge, ipcRenderer } from 'electron';
import type { Api, Events } from '../shared/types';

// Einzige Verbindung zwischen Webseite und Hauptprozess. Der Hauptprozess nimmt nur bekannte Kanaele an.
const bridge = {
  async invoke(channel: keyof Api, ...args: unknown[]): Promise<unknown> {
    const result = await ipcRenderer.invoke(channel, ...args) as { ok: true; value: unknown } | { ok: false; error: string };
    if (!result.ok) throw new Error(result.error);
    return result.value;
  },
  on(channel: keyof Events, listener: (payload: unknown) => void): () => void {
    const handler = (_event: unknown, payload: unknown): void => listener(payload);
    ipcRenderer.on(channel, handler);
    return () => { ipcRenderer.off(channel, handler); };
  },
};
contextBridge.exposeInMainWorld('nachtfalk', bridge);