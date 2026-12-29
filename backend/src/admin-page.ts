// Admin-Oberfläche als Text, damit sie auch auf Cloudflare Workers ohne Dateisystem ausgeliefert werden kann.
export const ADMIN_HTML = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Nachtfalk Creator-Verwaltung</title><link rel="stylesheet" href="/admin/style.css">
</head>
<body>
<main id="login" hidden>
  <h1>Creator-Verwaltung</h1>
  <form id="login-form"><label>Admin-Schlüssel<input id="key" type="password" autocomplete="current-password" required></label><button class="primary">Anmelden</button></form>
</main>
<main id="app" hidden>
  <header><h1>Creator-Verwaltung</h1><div><button id="new" class="primary">Creator anlegen</button><button id="logout">Abmelden</button></div></header>
  <table><thead><tr><th>Code</th><th>Name</th><th>Unterstützer</th><th>Status</th><th></th></tr></thead><tbody id="rows"></tbody></table>
  <p id="empty" hidden>Noch keine Creator. Lege den ersten an.</p>
</main>
<p id="message" role="status"></p>
<dialog id="dialog"><form id="form">
  <h2 id="form-title"></h2>
  <div class="two"><label>Code<input name="code" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_\\-]+"></label><label>Name<input name="name" required maxlength="40"></label></div>
  <label>Beschreibung<textarea name="bio" rows="3" maxlength="400"></textarea></label>
  <div class="two"><label>Farbe<input name="color" type="color" value="#f2a93b"></label><label>Läuft ab am (optional)<input name="expires" type="date"></label></div>
  <label>Bild-Adresse (https, optional)<input name="avatarUrl" type="url" maxlength="500"></label>
  <label>Links, je Zeile „Name | https://…“<textarea name="links" rows="3"></textarea></label>
  <label class="check"><input name="active" type="checkbox" checked> Code ist aktiv</label>
  <p id="form-error" role="alert"></p>
  <footer><button type="button" id="cancel">Abbrechen</button><button class="primary">Speichern</button></footer>
</form></dialog>
<script src="/admin/app.js"></script>
</body></html>`;

export const ADMIN_CSS = `*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:#0d1412;color:#e9efe9;font:16px/1.5 Bahnschrift,"Segoe UI",sans-serif;color-scheme:dark}
main{max-width:960px;margin:0 auto;padding:40px 20px}#login{max-width:420px;padding-top:18vh}
h1{font-size:28px;margin:0 0 20px}h2{margin:0;font-size:22px}
header,footer{display:flex;justify-content:space-between;align-items:start;gap:12px;flex-wrap:wrap}footer{justify-content:flex-end}
form{display:grid;gap:14px}label{display:grid;gap:4px;font-size:14px;color:#a3b3ab}
input,textarea{font:16px/1.4 inherit;font-size:16px;color:#e9efe9;background:#0a100e;border:1px solid #ffffff30;border-radius:8px;padding:9px 12px;width:100%}
input[type=color]{height:42px;padding:3px}.check{display:flex;align-items:center;gap:8px;color:inherit}.check input{width:auto}
.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
button{font:600 15px inherit;font-family:inherit;color:#e9efe9;background:#22312c;border:0;border-radius:8px;padding:10px 16px;cursor:pointer}button:hover{background:#2d4039}
.primary{background:#f2a93b;color:#0d1412}.primary:hover{background:#ffc161}.danger{color:#ffb09c}
:focus-visible{outline:2px solid #f2a93b;outline-offset:2px}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:14px;color:#a3b3ab;font-weight:500}th,td{padding:12px 8px;border-bottom:1px solid #ffffff1a}td:last-child{text-align:right;white-space:nowrap}td button{margin-left:6px;padding:7px 12px}
dialog{width:min(560px,calc(100vw - 24px));border:0;border-radius:14px;background:#16211d;color:inherit;padding:24px}dialog::backdrop{background:#050807c0}
#message{text-align:center;min-height:24px}#message.bad,#form-error{color:#ff9a82}#form-error{margin:0}
@media(max-width:640px){th:nth-child(3),td:nth-child(3){display:none}.two{grid-template-columns:1fr}td button{padding:7px 9px}}`;

export const ADMIN_JS = `'use strict';
const $ = (id) => document.getElementById(id);
let creators = [], editing = null;
const say = (text, bad) => { $('message').textContent = text; $('message').className = bad ? 'bad' : ''; };
async function api(method, path, body) {
  const res = await fetch('/api/admin/' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== 'login') show(false);
  if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
  return data;
}
function show(loggedIn) { $('login').hidden = loggedIn; $('app').hidden = !loggedIn; if (!loggedIn) $('key').focus(); }
const el = (tag, text, props) => Object.assign(document.createElement(tag), text === undefined ? {} : { textContent: text }, props);
const status = (c) => !c.active ? 'Inaktiv' : c.expiresAt && c.expiresAt <= Date.now() ? 'Abgelaufen' : c.expiresAt ? 'Bis ' + new Date(c.expiresAt).toLocaleDateString('de') : 'Aktiv';
async function load() {
  creators = await api('GET', 'creators');
  show(true);
  $('empty').hidden = creators.length > 0;
  $('rows').replaceChildren(...creators.map((c) => {
    const row = el('tr'), last = el('td');
    row.append(el('td', c.code), el('td', c.name), el('td', c.supporters), el('td', status(c)), last);
    last.append(el('button', 'Bearbeiten', { onclick: () => open(c) }), el('button', 'Löschen', { className: 'danger', onclick: () => remove(c) }));
    return row;
  }));
}
function open(c) {
  editing = c || null;
  const f = $('form').elements;
  $('form').reset();
  $('form-error').textContent = '';
  $('form-title').textContent = c ? c.name + ' bearbeiten' : 'Creator anlegen';
  f.code.readOnly = !!c;
  if (c) {
    f.code.value = c.code; f.name.value = c.name; f.bio.value = c.bio; f.color.value = c.color; f.avatarUrl.value = c.avatarUrl; f.active.checked = c.active;
    f.links.value = c.links.map((l) => l.label + ' | ' + l.url).join('\\n');
    if (c.expiresAt) { const d = new Date(c.expiresAt); f.expires.value = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); }
  }
  $('dialog').showModal();
}
async function remove(c) {
  if (!confirm('„' + c.name + '“ und alle Zuordnungen zum Code ' + c.code + ' endgültig löschen?')) return;
  try { await api('DELETE', 'creators/' + encodeURIComponent(c.code)); say(c.name + ' gelöscht.'); await load(); } catch (e) { say(e.message, true); }
}
$('new').onclick = () => open();
$('cancel').onclick = () => $('dialog').close();
$('logout').onclick = async () => { await api('POST', 'logout').catch(() => {}); show(false); say(''); };
$('login-form').onsubmit = async (e) => {
  e.preventDefault();
  try { await api('POST', 'login', { key: $('key').value }); $('key').value = ''; say(''); await load(); } catch (err) { say(err.message, true); }
};
$('form').onsubmit = async (e) => {
  e.preventDefault();
  const f = $('form').elements;
  const links = f.links.value.split('\\n').filter((l) => l.trim()).map((l) => { const i = l.indexOf('|'); return { label: l.slice(0, i).trim(), url: l.slice(i + 1).trim() }; });
  if (links.some((l) => !l.label)) { $('form-error').textContent = 'Links brauchen die Form: Name | https://…'; return; }
  // Der Code gilt bis zum Ende des gewählten Tages.
  const expiresAt = f.expires.value ? new Date(f.expires.value + 'T23:59:59').getTime() : null;
  const body = { code: f.code.value, name: f.name.value, bio: f.bio.value, color: f.color.value, avatarUrl: f.avatarUrl.value, active: f.active.checked, links, expiresAt };
  try {
    await api(editing ? 'PUT' : 'POST', editing ? 'creators/' + encodeURIComponent(editing.code) : 'creators', body);
    $('dialog').close(); say('Gespeichert.'); await load();
  } catch (err) { $('form-error').textContent = err.message; }
};
load().catch((e) => { if ($('login').hidden) say(e.message, true); });
`;
