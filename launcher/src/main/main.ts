import { app, BrowserWindow, dialog, globalShortcut, ipcMain, net, Notification, protocol, safeStorage, session, shell } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Api, AppInfo, Events, Notice, Profile } from '../shared/types';
import { Accounts, type SecretBox } from './accounts';
import { isWebUrl } from './address';
import { Bridge } from './bridge';
import { Browser } from './browser';
import { ProfileStore, SettingsStore, totalMemoryMb } from './config';
import * as content from './content';
import { Creators } from './creators';
import { Game, officialProfileFiles, openOfficialLauncher } from './game';
import { getJson } from './net';
import { Sounds, SOUND_TYPES } from './sounds';
import { Spotify } from './spotify';
import { dataPath, instanceDir, readJson, setDataRoot } from './store';
import { latestRelease, listVersions } from './versions';

protocol.registerSchemesAsPrivileged([{ scheme: 'nf', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// Eigener Datenordner für Tests, ohne echte Benutzerdaten anzufassen.
const testDir = process.env['NACHTFALK_DATA_DIR'];
if (testDir && !app.isPackaged) app.setPath('userData', testDir);

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(main).catch((error: unknown) => {
  dialog.showErrorBox('Nachtfalk Client', error instanceof Error ? error.message : String(error));
  app.exit(1);
});

interface AppConfig { microsoftClientId: string; spotifyClientId: string; backendUrl: string; githubRepo: string }

async function main(): Promise<void> {
  setDataRoot(app.getPath('userData'));
  app.setAppUserModelId('de.nachtfalk.client');
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const resources = join(base, app.isPackaged ? 'app-resources' : 'resources');
  const appConfig: AppConfig = { microsoftClientId: '', spotifyClientId: '', backendUrl: '', githubRepo: '', ...readJson<Partial<AppConfig>>(join(base, 'app.config.json'), {}) };

  const settings = new SettingsStore();
  const profiles = new ProfileStore();
  // Eigene Einträge in den Einstellungen gehen vor, sonst gilt die mitgelieferte Konfiguration.
  const microsoftId = (): string => settings.value.microsoftClientId || appConfig.microsoftClientId;
  const spotifyId = (): string => settings.value.spotifyClientId || appConfig.spotifyClientId;

  const window = new BrowserWindow({
    width: 1280, height: 800, minWidth: 980, minHeight: 640, show: false, frame: false, backgroundColor: '#0d1412', title: 'Nachtfalk Client',
    icon: join(resources, 'icon.png'),
    webPreferences: { preload: join(__dirname, '../preload/preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const send = <K extends keyof Events>(channel: K, payload: Events[K]): void => {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  };
  const focus = (): void => { if (window.isMinimized()) window.restore(); window.show(); window.focus(); };
  const openExternal = async (url: string): Promise<void> => {
    if (!isWebUrl(url)) throw new Error('Nur Webadressen können geöffnet werden.');
    await shell.openExternal(url);
  };
  const notify = (notice: Notice, kind?: 'game' | 'downloads' | 'spotify'): void => {
    const n = settings.value.notifications;
    if (kind && !n[kind]) return;
    send('notice', notice);
    if (n.system && !window.isFocused() && Notification.isSupported()) {
      const native = new Notification({ title: notice.title, body: notice.text ?? '', silent: true });
      native.on('click', focus);
      native.show();
    }
  };

  const box: SecretBox = {
    available: () => safeStorage.isEncryptionAvailable(),
    seal: (text) => safeStorage.encryptString(text).toString('base64'),
    open: (text) => safeStorage.decryptString(Buffer.from(text, 'base64')),
  };
  const accounts = new Accounts(box, microsoftId, openExternal);
  const spotify = new Spotify(box, spotifyId, openExternal, (s) => send('spotify:state', s),
    (t) => notify({ kind: 'info', title: t.title, text: t.artist }, 'spotify'));
  const creators = new Creators(() => settings.value.backendUrl || appConfig.backendUrl);
  const browser = new Browser(window, () => settings.value.browser, (s) => send('browser:state', s), (n) => notify(n, 'downloads'));

  const playSound = (id: string): boolean => { if (!sounds.find(id)) return false; send('soundboard:play', id); return true; };
  const registerHotkeys = (): void => {
    globalShortcut.unregisterAll();
    const { globalHotkeys, stopHotkey } = settings.value.soundboard;
    if (!globalHotkeys) return;
    const failed: string[] = [];
    const bind = (key: string, run: () => void): void => {
      try { if (!globalShortcut.register(key, run)) failed.push(key); } catch { failed.push(key); }
    };
    for (const s of sounds.library.sounds) if (s.hotkey) bind(s.hotkey, () => playSound(s.id));
    if (stopHotkey) bind(stopHotkey, () => send('soundboard:stop', null));
    if (failed.length) notify({ kind: 'error', title: 'Tastenkürzel belegt', text: `Ein anderes Programm benutzt schon: ${failed.join(', ')}` });
  };
  const sounds: Sounds = new Sounds(() => registerHotkeys());

  const bridge = new Bridge({
    state: () => ({
      track: spotify.state.track ?? null, canControl: spotify.state.canControl !== false,
      sounds: sounds.library.sounds.map((s) => ({ id: s.id, name: s.name, category: s.category })),
    }),
    playSound,
    stopSounds: () => send('soundboard:stop', null),
    spotify: (action) => spotify.control(action),
    openBrowser: () => {
      // Windows lässt ein Programm im Hintergrund sein Fenster nicht einfach nach vorn holen; so liegt es trotzdem über dem Spiel.
      window.setAlwaysOnTop(true);
      focus();
      window.setAlwaysOnTop(false);
      send('navigate', 'browser');
    },
  });
  await bridge.start();

  const game = new Game({
    resources,
    concurrency: () => settings.value.performance.downloadConcurrency,
    highPriority: () => settings.value.performance.highPriority,
    identity: () => accounts.identity(),
    prepareBridge: (dir) => bridge.writeFile(dir),
    onState: (state) => {
      send('game:state', state);
      if (state.status !== 'running') return;
      if (settings.value.minecraft.onLaunch === 'minimize') window.minimize();
      if (settings.value.minecraft.onLaunch === 'hide') window.hide();
    },
    onLog: (line) => send('game:log', line),
    onExit: (profile, code, seconds) => {
      if (settings.value.minecraft.onLaunch !== 'keep') focus();
      if (profiles.importHud(profile.id)) send('profiles:changed', profiles.all);
      if (code !== 0) notify({ kind: 'error', title: 'Minecraft wurde unerwartet beendet', text: `Fehlercode ${code}. Das Protokoll findest du unter „Spielen“.` }, 'game');
      else notify({ kind: 'info', title: 'Minecraft beendet', text: `Spielzeit: ${Math.max(1, Math.round(seconds / 60))} Min.` }, 'game');
    },
  });

  // --- eigenes Protokoll: Oberfläche, Sounds und Bilder ---
  const rendererRoot = join(__dirname, '../renderer');
  session.defaultSession.protocol.handle('nf', async (request) => {
    const url = new URL(request.url);
    const name = decodeURIComponent(url.pathname).slice(1);
    let file: string | undefined;
    if (url.host === 'app') {
      const path = normalize(join(rendererRoot, name || 'index.html'));
      if (path.startsWith(rendererRoot + sep)) file = path;
    } else if (url.host === 'sound') {
      const sound = sounds.find(name);
      if (sound) file = sounds.path(sound);
    } else if (url.host === 'image') {
      const image = readdirSafe(dataPath('images')).find((f) => f === name);
      if (image) file = dataPath('images', image);
    }
    if (!file || !existsSync(file)) return new Response('Nicht gefunden', { status: 404 });
    const response = await net.fetch(pathToFileURL(file).href, { headers: request.headers });
    // Nur die eigene Oberfläche darf Sounds als Daten lesen.
    const headers = new Headers(response.headers);
    headers.set('Access-Control-Allow-Origin', 'nf://app');
    return new Response(response.body, { status: response.status, headers });
  });
  // Die Oberfläche braucht nur die Auswahl des Ausgabegeräts, sonst keine Sonderrechte.
  const ownPermission = (permission: string): boolean => ['speaker-selection', 'media'].includes(permission);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ownPermission(permission));
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'speaker-selection'));

  // --- Aufrufe der Oberfläche ---
  const handle = <K extends keyof Api>(channel: K, fn: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Promise<Awaited<ReturnType<Api[K]>>>): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      if (event.senderFrame !== window.webContents.mainFrame) throw new Error('Nicht erlaubt');
      try {
        return { ok: true, value: await fn(...(args as Parameters<Api[K]>)) };
      } catch (error) {
        console.error(channel, error);
        return { ok: false, error: error instanceof Error ? error.message : 'Unbekannter Fehler' };
      }
    });
  };
  const requireIdle = (id: string): Profile => {
    if (game.state.status !== 'idle' && game.state.profileId === id) throw new Error('Das geht nicht, solange das Spiel mit diesem Profil läuft.');
    return profiles.require(id);
  };

  let latest: AppInfo['latestVersion'];
  if (/^[\w.-]+\/[\w.-]+$/.test(appConfig.githubRepo)) {
    void getJson<{ tag_name: string; html_url: string }>(`https://api.github.com/repos/${appConfig.githubRepo}/releases/latest`)
      .then((r) => {
        const version = r.tag_name.replace(/^v/, '');
        if (version.localeCompare(app.getVersion(), undefined, { numeric: true }) > 0) {
          latest = { version, url: r.html_url };
          notify({ kind: 'info', title: `Version ${version} ist da`, text: 'Den Download findest du auf der Startseite.' });
        }
      }).catch(() => undefined);
  }

  handle('app:info', () => ({
    version: app.getVersion(), microsoftConfigured: !!microsoftId(), officialLauncher: officialProfileFiles().length > 0,
    dataDir: app.getPath('userData'), totalMemoryMb: totalMemoryMb(), latestVersion: latest,
  }));
  handle('app:openExternal', openExternal);
  handle('app:openFolder', async (what, id) => {
    const dir = what === 'profile' && id ? instanceDir(profiles.require(id).id) : app.getPath('userData');
    mkdirSync(dir, { recursive: true });
    await shell.openPath(dir);
  });
  handle('app:pickImage', async (slot) => {
    if (slot !== 'background' && slot !== 'logo') throw new Error('Ungültig');
    const picked = await dialog.showOpenDialog(window, { properties: ['openFile'], filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    const source = picked.filePaths[0];
    if (!source) return null;
    mkdirSync(dataPath('images'), { recursive: true });
    for (const old of readdirSafe(dataPath('images'))) if (old.startsWith(`${slot}-`)) rmSync(dataPath('images', old));
    const name = `${slot}-${Date.now()}${extname(source).toLowerCase()}`;
    copyFileSync(source, dataPath('images', name));
    return name;
  });
  handle('window:control', (action) => {
    if (action === 'minimize') window.minimize();
    else if (action === 'maximize') { if (window.isMaximized()) window.unmaximize(); else window.maximize(); }
    else window.close();
  });
  handle('settings:get', () => settings.value);
  handle('settings:set', (next) => {
    const before = JSON.stringify(settings.value.soundboard);
    const value = settings.set(next);
    if (before !== JSON.stringify(value.soundboard)) registerHotkeys();
    spotify.configChanged();
    return value;
  });

  handle('accounts:list', () => accounts.list());
  handle('accounts:login', async () => { const list = await accounts.signIn(); focus(); return list; });
  handle('accounts:cancelLogin', () => accounts.cancel());
  handle('accounts:select', (uuid) => accounts.select(uuid));
  handle('accounts:logout', (uuid) => accounts.signOut(uuid));

  handle('versions:list', () => listVersions());
  handle('profiles:list', async () => {
    if (!profiles.all.length) profiles.create('Standard', await latestRelease().catch(() => '26.4.1'), 'fabric');
    for (const p of profiles.all) profiles.importHud(p.id);
    return { profiles: profiles.all, activeId: profiles.activeId };
  });
  handle('profiles:save', (profile) => {
    const old = requireIdle(profile.id);
    if ((old.mcVersion !== profile.mcVersion || old.loader !== profile.loader) && content.listContent(profile.id, 'mod').some((m) => m.enabled && !m.builtin)) {
      notify({ kind: 'info', title: 'Mods prüfen', text: 'Vorhandene Mods passen vielleicht nicht zur neuen Version. Installiere sie bei Bedarf neu.' });
    }
    return profiles.update(profile);
  });
  handle('profiles:create', (input) => profiles.create(input.name, input.mcVersion, input.loader));
  handle('profiles:duplicate', (id) => profiles.duplicate(id));
  handle('profiles:delete', (id) => { requireIdle(id); return profiles.delete(id); });
  handle('profiles:activate', (id) => profiles.activate(id));

  handle('content:list', (id, kind) => content.listContent(profiles.require(id).id, kind));
  handle('content:search', (id, kind, query, offset) => content.searchModrinth(profiles.require(id), kind, query, offset));
  handle('content:install', async (id, kind, projectId) => content.installProject(requireIdle(id), kind, projectId));
  handle('content:addFiles', async (id, kind) => {
    const profile = requireIdle(id);
    const ext = kind === 'mod' ? 'jar' : 'zip';
    const picked = await dialog.showOpenDialog(window, { properties: ['openFile', 'multiSelections'], filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    return content.addLocalFiles(profile.id, kind, picked.filePaths);
  });
  handle('content:toggle', (id, kind, file, enabled) => content.toggleContent(requireIdle(id).id, kind, file, enabled));
  handle('content:remove', (id, kind, file) => content.removeContent(requireIdle(id).id, kind, file));
  handle('content:performancePack', (id) => content.installPerformancePack(requireIdle(id)));

  handle('game:state', () => game.state);
  handle('game:logs', () => game.logs);
  handle('game:cancel', () => game.cancel());
  handle('game:launch', async (id) => {
    const profile = profiles.require(id);
    profiles.importHud(id);
    await game.launch(profile);
    profiles.touch(id);
  });
  handle('game:launchOfficial', async (id) => {
    const profile = profiles.require(id);
    profiles.importHud(id);
    await game.installOfficial(profile);
    profiles.touch(id);
    await openOfficialLauncher((path) => shell.openPath(path));
    notify({ kind: 'success', title: 'Profil übertragen', text: `Wähle im offiziellen Launcher „Nachtfalk: ${profile.name}“ und drücke Spielen.` }, 'game');
  });

  handle('sounds:get', () => sounds.library);
  handle('sounds:import', async (category) => {
    const picked = await dialog.showOpenDialog(window, {
      properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: Object.keys(SOUND_TYPES).map((e) => e.slice(1)) }],
    });
    return sounds.import(picked.filePaths, category);
  });
  handle('sounds:update', (sound) => sounds.update(sound));
  handle('sounds:remove', (id) => sounds.remove(id));
  handle('sounds:setCategories', (names) => sounds.setCategories(names));

  handle('spotify:state', () => spotify.state);
  handle('spotify:login', async () => { await spotify.signIn(); focus(); });
  handle('spotify:logout', () => spotify.signOut());
  handle('spotify:control', (action) => spotify.control(action));
  handle('spotify:volume', (percent) => spotify.volume(percent));
  handle('spotify:playlists', () => spotify.playlists());
  handle('spotify:playPlaylist', (uri) => spotify.playPlaylist(uri));

  handle('browser:state', () => browser.state);
  handle('browser:show', (bounds) => browser.show(bounds && {
    x: Math.round(bounds.x), y: Math.round(bounds.y), width: Math.round(bounds.width), height: Math.round(bounds.height),
  }));
  handle('browser:open', (input) => browser.open(input));
  handle('browser:navigate', (input) => browser.navigate(input));
  handle('browser:action', (action) => browser.action(action));
  handle('browser:select', (id) => browser.select(id));
  handle('browser:close', (id) => browser.close(id));
  handle('browser:clearData', () => browser.clearData());

  handle('creators:state', () => creators.state);
  handle('creators:list', () => creators.list());
  handle('creators:redeem', (code) => creators.redeem(code));
  handle('creators:clear', () => creators.clear());

  // --- Fenster ---
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  app.on('second-instance', focus);
  app.on('window-all-closed', () => app.quit());
  let cleaned = false;
  app.on('before-quit', (event) => {
    if (cleaned) return;
    event.preventDefault();
    cleaned = true;
    globalShortcut.unregisterAll();
    spotify.stop();
    bridge.stop();
    void browser.shutdown().catch(() => undefined).finally(() => app.quit());
  });

  registerHotkeys();
  spotify.start();
  await window.loadURL('nf://app/index.html');
}

function readdirSafe(dir: string): string[] { try { return readdirSync(dir); } catch { return []; } }
