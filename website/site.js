const config = window.NACHTFALK ?? {};
const $ = (selector) => document.querySelector(selector);
const isRepo = (value) => /^[\w.-]+\/[\w.-]+$/.test(value ?? '');

/** Unter benutzer.github.io/repo verrät schon die Adresse, wohin die Seite gehört. */
function findRepo() {
  if (isRepo(config.githubRepo)) return config.githubRepo;
  const owner = /^([\w-]+)\.github\.io$/.exec(location.hostname)?.[1];
  if (!owner) return '';
  const folder = location.pathname.split('/')[1];
  const repo = `${owner}/${folder && !folder.includes('.html') ? folder : `${owner}.github.io`}`;
  return isRepo(repo) ? repo : '';
}
const repo = findRepo();

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
const date = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

/** Welche Datei eines Releases zu welchem System gehört. Die Namen vergibt launcher/package.json. */
const FILES = {
  windows: [[/\.exe$/, 'Setup für Windows']],
  linux: [[/\.AppImage$/, 'AppImage'], [/linux\.tar\.gz$/, 'Archiv (tar.gz)']],
  mac: [[/mac-arm64\.dmg$/, 'Apple-Chip'], [/mac-x64\.dmg$/, 'Intel']],
};
const NAMES = { windows: 'Windows', linux: 'Linux', mac: 'macOS' };
const filesOf = (release, system) => FILES[system].flatMap(([pattern, label]) => {
  const asset = release.assets.find((f) => pattern.test(f.name));
  return asset ? [{ label, url: asset.browser_download_url, size: `${Math.round(asset.size / 1048576)} MB` }] : [];
});
const systemsOf = (release) => Object.keys(FILES).filter((system) => filesOf(release, system).length);
function visitorSystem() {
  const agent = navigator.userAgent;
  if (/iPhone|iPad|Android/.test(agent) || (/Mac/.test(agent) && navigator.maxTouchPoints > 1)) return undefined;
  return /Windows/.test(agent) ? 'windows' : /Mac/.test(agent) ? 'mac' : /Linux/.test(agent) ? 'linux' : undefined;
}

function setupLook() {
  const look = $('[data-look]');
  if (!look) return;
  const tabs = [...look.querySelectorAll('[role=tab]')];
  const panel = look.querySelector('[role=tabpanel]');
  const select = (tab, focus) => {
    for (const t of tabs) { t.ariaSelected = String(t === tab); t.tabIndex = t === tab ? 0 : -1; }
    const [width, height] = tab.dataset.size.split('x');
    panel.setAttribute('aria-labelledby', tab.id);
    panel.replaceChildren(el('img', { src: `assets/bilder/${tab.dataset.src}`, alt: tab.dataset.alt, width, height }));
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      const next = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      select(tabs.at(next % tabs.length), true);
    });
  });
}

async function setupReleases() {
  const info = $('[data-release-info]');
  if (!info) return;
  let releases = [], failed = false;
  if (repo) {
    try { releases = (await getJson(`https://api.github.com/repos/${repo}/releases?per_page=30`)).filter((r) => !r.draft && !r.prerelease); }
    catch { failed = true; }
  }
  const latest = releases.find((r) => systemsOf(r).length);
  if (latest) {
    info.textContent = `Version ${latest.tag_name.replace(/^v/, '')} vom ${date(latest.published_at)}.`;
    for (const system of systemsOf(latest)) {
      $(`[data-system=${system}] [data-files]`).replaceChildren(...filesOf(latest, system).map((f) =>
        el('a', { className: 'btn', href: f.url }, f.label, el('small', { textContent: f.size }))));
    }
    const own = visitorSystem();
    if (own && systemsOf(latest).includes(own)) {
      const button = $('[data-download]');
      button.textContent = `Für ${NAMES[own]} herunterladen`;
      // Beim Mac muss man erst den Chip wählen, darum führt der Knopf dort nur zur Auswahl.
      if (own !== 'mac') button.href = filesOf(latest, own)[0].url;
    }
  } else if (failed) {
    info.replaceChildren('GitHub ist gerade nicht erreichbar. Alle Versionen findest du ', el('a', { href: `https://github.com/${repo}/releases`, textContent: 'direkt auf GitHub' }), '.');
  } else {
    info.textContent = 'Es ist noch keine Version veröffentlicht. Sobald es eine gibt, erscheint hier der Download.';
  }

  const list = $('[data-versions]');
  try {
    const versions = await getJson('versions.json');
    list.replaceChildren(...versions.map((v) => {
      const release = releases.find((r) => r.tag_name === `v${v.version}`);
      const head = el('div', {}, el('h3', { textContent: v.version }),
        el('p', { className: 'muted', textContent: release ? date(release.published_at) : 'Noch nicht veröffentlicht' }),
        el('p', { className: 'muted', textContent: v.minecraft }));
      if (release) head.append(el('p', {}, el('a', { href: release.html_url, textContent: 'Alle Dateien auf GitHub' })));
      return el('div', { className: 'version' }, head, el('ul', {}, ...v.changes.map((c) => el('li', { textContent: c }))));
    }));
  } catch {
    list.replaceChildren(el('p', { textContent: 'Die Versionsliste konnte nicht geladen werden. Lade die Seite neu.' }));
  }
}

async function setupCreators() {
  const list = $('[data-creators]');
  if (!list) return;
  // Ohne eigenen Creator-Server gilt die feste Liste neben dieser Seite.
  const source = /^https?:\/\//.test(config.backendUrl ?? '') ? `${config.backendUrl.replace(/\/+$/, '')}/api/creators` : 'creators.json';
  try {
    const creators = await getJson(source);
    if (!creators.length) return;
    list.replaceChildren(...creators.map((c) => {
      const item = el('li', {}, el('h3', { textContent: c.name }), el('p', {}, 'Code: ', el('code', { textContent: c.code })));
      if (/^https:\/\//.test(c.avatarUrl ?? '')) item.prepend(el('img', { src: c.avatarUrl, alt: '', width: 72, height: 72, loading: 'lazy' }));
      if (/^#[0-9a-f]{6}$/i.test(c.color ?? '')) item.style.setProperty('--c', c.color);
      if (c.bio) item.append(el('p', { className: 'muted', textContent: c.bio }));
      for (const link of c.links ?? []) {
        if (/^https:\/\//.test(link.url)) item.append(el('p', {}, el('a', { href: link.url, textContent: link.label, rel: 'noopener nofollow' })));
      }
      return item;
    }));
    list.hidden = false;
  } catch {
    $('[data-creators-info]').textContent = 'Die Creator-Liste ist gerade nicht erreichbar.';
  }
}

function setupContact() {
  const contact = $('[data-contact]');
  if (!contact) return;
  const links = [];
  if (repo) links.push(el('a', { href: `https://github.com/${repo}/issues`, textContent: 'Problem auf GitHub melden' }), el('a', { href: `https://github.com/${repo}`, textContent: 'Quellcode ansehen' }));
  if (/^[^\s@]+@[^\s@]+$/.test(config.email ?? '')) links.push(el('a', { href: `mailto:${config.email}`, textContent: config.email }));
  if (links.length) contact.replaceChildren(...links.flatMap((link, i) => (i ? [' oder ', link] : [link])));
}

setupLook();
setupContact();
void setupReleases();
void setupCreators();
