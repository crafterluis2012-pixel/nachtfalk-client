import type { AccountInfo } from '../shared/types';
import { getJson, HttpError } from './net';
import { authorize, tokenRequest, type TokenSet } from './oauth';
import { dataPath, readJson, writeJson } from './store';
import { fetchDataUrl, type LaunchIdentity } from './versions';

const MS = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

/** Verschlüsselt mit dem Schlüsselspeicher des Betriebssystems (Windows: DPAPI). */
export interface SecretBox { available(): boolean; seal(text: string): string; open(text: string): string }

interface StoredAccount { uuid: string; name: string; skin?: string; slim: boolean; capes: string[]; refresh?: string }
interface AccountFile { active?: string; accounts: StoredAccount[] }
interface McProfile { id: string; name: string; skins?: { state: string; url: string; variant: string }[]; capes?: { alias: string; state: string }[] }

const XSTS_ERRORS: Record<string, string> = {
  2148916227: 'Dieses Konto ist bei Xbox gesperrt.',
  2148916233: 'Zu diesem Microsoft-Konto gehört noch kein Xbox-Profil. Lege es auf xbox.com an und versuche es erneut.',
  2148916235: 'Xbox Live ist in deinem Land nicht verfügbar.',
  2148916236: 'Das Konto braucht eine Altersbestätigung auf xbox.com.',
  2148916237: 'Das Konto braucht eine Altersbestätigung auf xbox.com.',
  2148916238: 'Das ist ein Kinderkonto. Ein Erwachsener muss es zuerst zu einer Microsoft-Familie hinzufügen.',
};

const postJson = <T>(url: string, body: unknown): Promise<T> => getJson<T>(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
});

/** Prüft anhand der Mojang-Antwort, ob das Konto die Java Edition besitzt (Kauf oder Game Pass). */
export function ownsJavaEdition(items: { name: string }[]): boolean {
  return items.some((i) => ['product_minecraft', 'game_minecraft', 'product_game_pass_pc', 'product_game_pass_ultimate'].includes(i.name));
}

async function minecraftLogin(msAccessToken: string): Promise<{ token: string; expiresAt: number; profile: McProfile }> {
  type Xbox = { Token: string; DisplayClaims: { xui: { uhs: string }[] } };
  const xbl = await postJson<Xbox>('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` },
    RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
  });
  const xsts = await postJson<Xbox>('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT',
  }).catch((error: unknown) => {
    const code = error instanceof HttpError ? error.json<{ XErr?: number }>()?.XErr : undefined;
    throw code ? new Error(XSTS_ERRORS[code] ?? `Xbox Live hat die Anmeldung abgelehnt (Code ${code}).`) : error;
  });
  const mc = await postJson<{ access_token: string; expires_in: number }>('https://api.minecraftservices.com/authentication/login_with_xbox', {
    identityToken: `XBL3.0 x=${xsts.DisplayClaims.xui[0]!.uhs};${xsts.Token}`,
  }).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 403) {
      throw new Error('Microsoft hat diese Client-ID noch nicht für Minecraft freigeschaltet. Die Anleitung erklärt den Antrag. Bis dahin kannst du „Über offiziellen Launcher starten“ nutzen.');
    }
    throw error;
  });
  const headers = { Authorization: `Bearer ${mc.access_token}` };
  const owned = await getJson<{ items: { name: string }[] }>('https://api.minecraftservices.com/entitlements/mcstore', { headers });
  if (!ownsJavaEdition(owned.items ?? [])) {
    throw new Error('Dieses Konto besitzt keine Minecraft: Java Edition. Zum Spielen brauchst du eine gültige Lizenz.');
  }
  const profile = await getJson<McProfile>('https://api.minecraftservices.com/minecraft/profile', { headers }).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) {
      throw new Error('Dieses Konto hat noch keinen Minecraft-Spielernamen. Lege ihn auf minecraft.net an.');
    }
    throw error;
  });
  return { token: mc.access_token, expiresAt: Date.now() + (mc.expires_in - 300) * 1000, profile };
}

export class Accounts {
  private file: AccountFile;
  /** Spiel-Tokens bleiben nur im Arbeitsspeicher. */
  private tokens = new Map<string, { token: string; expiresAt: number }>();
  private refreshes = new Map<string, string>();
  private login?: AbortController;

  constructor(private box: SecretBox, private clientId: () => string, private openUrl: (url: string) => void | Promise<void>) {
    this.file = readJson<AccountFile>(dataPath('accounts.json'), { accounts: [] });
  }

  list(): AccountInfo[] {
    return this.file.accounts.map(({ refresh, ...a }) => ({
      ...a, active: a.uuid === this.file.active, needsLogin: !refresh && !this.refreshes.has(a.uuid),
    }));
  }

  async signIn(): Promise<AccountInfo[]> {
    const clientId = this.clientId();
    if (!clientId) throw new Error('Es ist noch keine Microsoft-Client-ID eingetragen (Einstellungen → Account).');
    this.login?.abort();
    this.login = new AbortController();
    const tokens = await authorize({
      authorizeUrl: `${MS}/authorize`, tokenUrl: `${MS}/token`, clientId, scope: SCOPE,
      redirectHost: 'localhost', redirectPath: '/', port: 0,
      extra: { prompt: 'select_account' }, openUrl: this.openUrl, signal: this.login.signal,
    });
    const uuid = await this.accept(tokens);
    this.file.active = uuid;
    this.save();
    return this.list();
  }
  cancel(): void { this.login?.abort(); }

  select(uuid: string): AccountInfo[] {
    if (this.file.accounts.some((a) => a.uuid === uuid)) { this.file.active = uuid; this.save(); }
    return this.list();
  }

  /** Löscht alle lokal gespeicherten Anmeldedaten dieses Kontos. */
  signOut(uuid: string): AccountInfo[] {
    this.tokens.delete(uuid);
    this.refreshes.delete(uuid);
    this.file.accounts = this.file.accounts.filter((a) => a.uuid !== uuid);
    if (this.file.active === uuid) this.file.active = this.file.accounts[0]?.uuid;
    this.save();
    return this.list();
  }

  /** Liefert eine frische, geprüfte Identität für den Spielstart. Einen Offline-Modus gibt es bewusst nicht. */
  async identity(): Promise<LaunchIdentity> {
    const account = this.file.accounts.find((a) => a.uuid === this.file.active);
    if (!account) throw new Error('Melde dich zuerst mit deinem Microsoft-Konto an.');
    let current = this.tokens.get(account.uuid);
    if (!current || current.expiresAt < Date.now()) {
      const refresh = this.refreshes.get(account.uuid) ?? this.unseal(account);
      if (!refresh) throw new Error('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
      let tokens: TokenSet;
      try {
        tokens = await tokenRequest(`${MS}/token`, { client_id: this.clientId(), grant_type: 'refresh_token', refresh_token: refresh, scope: SCOPE });
      } catch (error) {
        if (error instanceof HttpError && error.status === 400) {
          delete account.refresh;
          this.refreshes.delete(account.uuid);
          this.save();
          throw new Error('Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
        }
        throw error;
      }
      const uuid = await this.accept(tokens);
      this.save();
      current = this.tokens.get(uuid)!;
    }
    return { uuid: account.uuid, name: account.name, accessToken: current.token, clientId: this.clientId() };
  }

  private async accept(tokens: TokenSet): Promise<string> {
    const { token, expiresAt, profile } = await minecraftLogin(tokens.access_token);
    const skin = profile.skins?.find((s) => s.state === 'ACTIVE');
    const previous = this.file.accounts.find((a) => a.uuid === profile.id);
    const account: StoredAccount = {
      uuid: profile.id,
      name: profile.name,
      slim: skin?.variant === 'SLIM',
      capes: (profile.capes ?? []).map((c) => c.alias),
      skin: skin ? await fetchDataUrl(skin.url.replace(/^http:/, 'https:'), 'image/png').catch(() => previous?.skin) : undefined,
      refresh: previous?.refresh,
    };
    if (tokens.refresh_token) {
      this.refreshes.set(account.uuid, tokens.refresh_token);
      // Ohne Betriebssystem-Verschlüsselung wird nichts auf die Festplatte geschrieben.
      account.refresh = this.box.available() ? this.box.seal(tokens.refresh_token) : undefined;
    }
    this.tokens.set(account.uuid, { token, expiresAt });
    if (previous) Object.assign(previous, account);
    else this.file.accounts.push(account);
    return account.uuid;
  }

  private unseal(account: StoredAccount): string | undefined {
    if (!account.refresh || !this.box.available()) return undefined;
    try { return this.box.open(account.refresh); } catch { return undefined; }
  }
  private save(): void { writeJson(dataPath('accounts.json'), this.file); }
}
