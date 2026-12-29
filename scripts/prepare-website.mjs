// Ergänzt beim Veröffentlichen, was die endgültige Adresse braucht: kanonische Links, Vorschaubild und Sitemap für Suchmaschinen.
// Aufruf: node scripts/prepare-website.mjs <Adresse> [Ordner]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [address, dir = 'website'] = process.argv.slice(2);
const base = new URL(address.replace(/\/*$/, '/')).href;
const pages = { 'index.html': base, 'anleitung.html': `${base}anleitung.html` };
// Sagt Google, wie die Website heißt und welche Schreibweisen dazugehören.
const siteData = JSON.stringify({
  '@context': 'https://schema.org', '@type': 'WebSite', name: 'Nachtfalk Client', url: base,
  alternateName: ['Nachtfalk', 'NachtfalkClient', 'Nachtfalk Client von Hypes'], author: { '@type': 'Person', name: 'Hypes' },
});
for (const [file, url] of Object.entries(pages)) {
  const path = join(dir, file);
  const html = readFileSync(path, 'utf8');
  if (html.includes('rel="canonical"')) continue;
  writeFileSync(path, html.replace('</head>', `<link rel="canonical" href="${url}">\n<meta property="og:url" content="${url}">\n<meta property="og:image" content="${base}assets/bilder/start.png">\n${file === 'index.html' ? `<script type="application/ld+json">${siteData}</script>\n` : ''}</head>`));
}
writeFileSync(join(dir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.values(pages).map((url) => `<url><loc>${url}</loc></url>`).join('\n')}
</urlset>
`);
console.log(`Website für ${base} vorbereitet.`);
