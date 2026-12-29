// Stellt Schriften, Landschaft und echte Bildschirmfotos für die Website bereit.
// Vorher Fotos erzeugen:
//   node launcher/scripts/e2e.mjs launcher/dist/shots      (Launcher)
//   cd mod; .\gradlew.bat runClientGameTest                (Spiel)
// Aufruf: node scripts/make-website-assets.mjs [Ordner mit Launcher-Fotos]
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const shots = resolve(process.argv[2] ?? join(root, 'launcher/dist/shots'));
const assets = join(root, 'website/assets');
for (const dir of ['schriften', 'bilder']) mkdirSync(join(assets, dir), { recursive: true });

const fonts = [['barlow', 400], ['barlow', 600], ['barlow-condensed', 700]];
for (const [family, weight] of fonts) {
  const file = `${family}-latin-${weight}-normal.woff2`;
  copyFileSync(join(root, 'node_modules/@fontsource', family, 'files', file), join(assets, 'schriften', file));
}
copyFileSync(join(root, 'node_modules/@fontsource/barlow/LICENSE'), join(assets, 'schriften/LICENSE.txt'));

// Dieselbe Blocklandschaft wie im Launcher (launcher/src/renderer/ui/Backdrop.tsx).
const W = 320, H = 180;
function ridge(base, amp, block, seed) {
  let d = `M0 ${H}`;
  for (let x = 0; x < W; x += block) {
    const n = Math.sin(x * 0.021 + seed) * 0.6 + Math.sin(x * 0.053 + seed * 2.3) * 0.3 + Math.sin(x * 0.13 + seed * 4.1) * 0.1;
    d += `V${Math.round((base - n * amp) / block) * block}H${x + block}`;
  }
  return `${d}V${H}Z`;
}
const lands = [[ridge(118, 26, 4, 1.3), '#1c332e'], [ridge(138, 18, 5, 4.2), '#142621'], [ridge(158, 10, 8, 2.1), '#0d1412']];
const stars = Array.from({ length: 46 }, (_, i) => `<rect x="${((i * 73.7) % W).toFixed(1)}" y="${((i * 37.3) % 84).toFixed(1)}" width=".7" height=".7" fill="#fff" opacity="${(0.25 + ((i * 17) % 10) / 16).toFixed(2)}"/>`);
writeFileSync(join(assets, 'landschaft.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" shape-rendering="crispEdges">
<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1412"/><stop offset=".5" stop-color="#1f3a35"/><stop offset=".85" stop-color="#8a5a2c"/></linearGradient>
<rect width="${W}" height="${H}" fill="url(#h)"/>
${stars.join('')}
<rect x="236" y="22" width="16" height="16" fill="#f2c77a"/><path d="M239 26h4v4h-4zM245 31h3v3h-3z" opacity=".12"/>
${lands.map(([d, fill]) => `<path d="${d}" fill="${fill}"/>`).join('\n')}
</svg>
`);

const game = join(root, 'mod/build/run/clientGameTest/screenshots');
const pictures = {
  'start.png': join(shots, '01-start.png'), 'hud.png': join(shots, '04-hud.png'), 'mods.png': join(shots, '06-modrinth.png'),
  'soundboard.png': join(shots, '08-soundboard.png'), 'creator.png': join(shots, '10-creator.png'), 'design.png': join(shots, '13-design.png'),
  'spiel-menue.png': join(game, '0000_hauptmenue.png'), 'spiel-leiste.png': join(game, '0004_leiste.png'),
};
let missing = 0;
for (const [name, from] of Object.entries(pictures)) {
  if (existsSync(from)) copyFileSync(from, join(assets, 'bilder', name));
  else { missing++; console.warn(`Fehlt: ${from}`); }
}
console.log(`Website-Dateien erzeugt${missing ? `, ${missing} Bild(er) fehlen` : ''}.`);
process.exit(missing ? 1 : 0);
