import type { SearchEngine } from '../shared/types';

const SEARCH: Record<SearchEngine, string> = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
};

export const isWebUrl = (url: string): boolean => /^https?:\/\//i.test(url);

/** Entscheidet wie ein normaler Browser: Adresse öffnen oder danach suchen. */
export function resolveInput(input: string, engine: SearchEngine): string {
  const text = input.trim();
  if (isWebUrl(text)) { try { return new URL(text).href; } catch { /* als Suche behandeln */ } }
  if (!/\s/.test(text)) {
    const host = text.split(/[/?#]/)[0]!;
    if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/i.test(host)) return `http://${text}`;
    if (/^([\p{L}\d-]+\.)+\p{L}{2,}(:\d+)?$/u.test(host)) { try { return new URL(`https://${text}`).href; } catch { /* als Suche behandeln */ } }
  }
  return SEARCH[engine] + encodeURIComponent(text);
}
