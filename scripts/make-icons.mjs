// Erzeugt Logo-SVG und Icon-PNGs aus einer Pixelkarte. Aufruf: node scripts/make-icons.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const COLORS = { d: '#3b544a', m: '#5d7f70', l: '#a9bdb4', w: '#e9efe9', a: '#f2a93b', k: '#0a0f0d' };
// Falkenkopf im Profil: Haube, Bartstreif, Auge, Hakenschnabel.
export const MAP = [
  '................',
  '....mmmmmm......',
  '..mmddddddmm....',
  '.mddddddddddm...',
  '.mdddddddddddm..',
  'mdddddkkkkkddd..',
  'mddddddaaakaal..',
  'mddddddakaaaall.',
  'mdddwwdaaadwalll',
  'mddwwwwdddwwwlll',
  'mddwwwwdddwwwwll',
  '.mdwwwwwddwww..l',
  '.mddwwwwwdww....',
  '..mddwwwwwww....',
  '...mdddwwww.....',
  '.....mmmm.......',
];

const rects = [];
MAP.forEach((row, y) => {
  for (let x = 0; x < 16;) {
    const c = row[x];
    let end = x + 1;
    while (end < 16 && row[end] === c) end++;
    if (c !== '.') rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${COLORS[c]}"/>`);
    x = end;
  }
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${rects.join('')}</svg>\n`;

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
  return out;
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function png(size, background) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = background ? Math.round(size * 0.11) : 0, inner = size - pad * 2, radius = background ? size * 0.2 : 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * (size * 4 + 1) + 1 + x * 4;
    const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0), dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
    if (background && Math.hypot(dx, dy) > radius) continue;
    const c = MAP[Math.floor((y - pad) / inner * 16)]?.[Math.floor((x - pad) / inner * 16)];
    const color = c && c !== '.' ? rgb(COLORS[c]) : background ? rgb('#0d1412') : null;
    if (color) raw.set([...color, 255], o);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const out = (path, data) => { const file = join(root, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); };
out('launcher/src/renderer/logo.svg', svg);
out('website/assets/logo.svg', svg);
out('launcher/resources/icon.png', png(512, true));
out('website/assets/icon.png', png(256, true));
out('mod/src/client/resources/assets/nachtfalk/icon.png', png(128, true));
console.log('Icons erzeugt.');