# Zugangsdaten einrichten

Jeder Teil ist unabhängig. Nichts davon ist nötig, um den Launcher zu starten.

Trage eine Client-ID zum Ausprobieren im Launcher unter „Optionen“ > „Account“ ein. Soll sie für alle Nutzer gelten, gehört sie in `launcher/app.config.json`. Client-IDs sind öffentlich. Ein „Client Secret“ brauchst du nirgends, trage es auch nirgends ein.

Manche Anbieter verlangen für ein Entwicklerkonto ein Mindestalter oder die Zustimmung der Eltern.

## Microsoft-Anmeldung (Direktstart)

Ohne diesen Schritt startet das Spiel über den offiziellen Minecraft Launcher.

1. Öffne [entra.microsoft.com](https://entra.microsoft.com) und melde dich an. Hat dein Konto noch kein Verzeichnis, führt Microsoft dich durch das Anlegen. Dabei kann eine Kreditkarte zur Prüfung verlangt werden.
2. „App-Registrierungen“ > „Neue Registrierung“. Name zum Beispiel „Nachtfalk Client“.
3. Kontotypen: eine Auswahl, die **persönliche Microsoft-Konten** einschließt.
4. Umleitungs-URI: Plattform „Öffentlicher Client/nativ (mobil und Desktop)“, Adresse `http://localhost`.
5. Unter „Authentifizierung“ die Einstellung „Öffentliche Clientflows zulassen“ auf „Ja“ stellen.
6. Die „Anwendungs-ID (Client)“ von der Übersichtsseite kopieren und im Launcher als „Microsoft-Client-ID“ eintragen.
7. Freischaltung für die Minecraft-Schnittstelle beantragen: [aka.ms/mce-reviewappid](https://aka.ms/mce-reviewappid). Das Formular fragt unter anderem nach der Client-ID. Mojang entscheidet, ob und wann freigeschaltet wird. Vorher lehnt Minecraft die Anmeldung mit dem Fehler 403 ab, und der Launcher erklärt das.

Der Launcher speichert keine Passwörter. Anmeldeschlüssel verschlüsselt er mit der Windows-Kontoverschlüsselung.

## Spotify

1. Öffne das [Spotify-Dashboard](https://developer.spotify.com/dashboard) und klicke auf „Create app“.
2. Redirect URI: `http://127.0.0.1:43821/callback`. Als Schnittstelle „Web API“ wählen.
3. Die „Client ID“ im Launcher als „Spotify-Client-ID“ eintragen und unter „Spotify“ verbinden.

Grenzen der kostenlosen Entwicklerstufe laut [Spotify](https://developer.spotify.com/documentation/web-api/concepts/access-tiers): Sie ist nur für nicht kommerzielle Projekte gedacht. Der Besitzer der App braucht Premium. Außer dir können höchstens fünf weitere Personen die App nutzen, und du musst sie im Dashboard eintragen. Die höhere Stufe setzt ein registriertes Unternehmen voraus.

Für eine öffentliche Version heißt das: Lass `spotifyClientId` leer. Wer Spotify nutzen will, legt eine eigene App an und trägt die ID selbst ein.

## Creator-Codes

Ohne eigenen Server gelten die Codes aus `website/creators.json`. Sie lassen sich einlösen, werden aber nicht gezählt, und ein Symbol wie der Smiley ist dann nur auf dem eigenen Bildschirm zu sehen. Damit andere Nachtfalk-Spieler es auch sehen, brauchst du den Server unten: Nur er weiß, welcher Spieler welchen Code nutzt.

Der Server speichert dafür die Minecraft-Spieler-ID zusammen mit dem Code. Außerdem fragt jeder Client alle zehn Sekunden mit den IDs der Mitspieler nach. Erwähne das in deiner Datenschutzerklärung.

Hast du einen eigenen Server, zählen nur noch die Codes dort. Lege SMILEY im Admin-Bereich also noch einmal an, mit der Bild-Adresse aus `website/creators.json`.

**Neues Symbol neben dem Namen:** Bild (64 × 64, durchsichtiger Hintergrund) nach `mod/src/client/resources/assets/nachtfalk/textures/font` legen, in `font/badges.json` ein weiteres Zeichen eintragen und den Code in `Badges.java` ergänzen. Danach muss eine neue Version erscheinen.

### Auf deinem Rechner

```powershell
npm.cmd run setup -w backend
```

Der Befehl zeigt einmalig deinen Admin-Schlüssel. Bewahre ihn sicher auf, zum Beispiel in einem Passwortmanager. Gespeichert wird nur eine Prüfsumme.

```powershell
npm.cmd run backend
```

Öffne [http://127.0.0.1:8787/admin](http://127.0.0.1:8787/admin), melde dich mit dem Schlüssel an und lege Creator an. Trage dann im Launcher unter „Optionen“ > „Account“ als „Creator-Server“ `http://127.0.0.1:8787` ein.

Schlüssel verloren? Diese Zeile erzeugt einen neuen, die Creator bleiben erhalten:

```powershell
npm.cmd run setup -w backend -- --neu
```

### Im Internet, kostenlos mit Cloudflare

Damit andere Codes einlösen können, muss das Backend öffentlich erreichbar sein. Der kostenlose Tarif von Cloudflare Workers reicht für den Anfang. Führe alles im Ordner `backend` aus, nachdem du dort lokal `setup` ausgeführt hast:

```powershell
npx.cmd wrangler login
```

```powershell
npx.cmd wrangler d1 create nachtfalk-creators
```

Trage die ausgegebene `database_id` in `backend/wrangler.jsonc` ein. Hinterlege dann die beiden Werte aus `backend/.env`. Jeder Befehl fragt nach dem Wert:

```powershell
npx.cmd wrangler secret put ADMIN_KEY_HASH
```

```powershell
npx.cmd wrangler secret put SESSION_SECRET
```

```powershell
npx.cmd wrangler deploy
```

Die ausgegebene Adresse (`https://nachtfalk-creators….workers.dev`) kommt in `launcher/app.config.json` und `website/config.js`, jeweils bei `backendUrl`. Der Admin-Bereich liegt unter derselben Adresse mit `/admin`.

## Sounds im Voice-Chat

1. Installiere ein virtuelles Audiokabel, zum Beispiel [VB-CABLE](https://vb-audio.com/Cable/) (Spendensoftware).
2. Launcher: „Optionen“ > „Soundboard“ > „Zusätzliches Gerät“ auf „CABLE Input“ stellen.
3. Voice-Chat: als Mikrofon „CABLE Output“ wählen.
4. Damit man auch deine Stimme hört: Windows-Soundeinstellungen > dein Mikrofon > „Abhören“ > „Dieses Gerät als Wiedergabequelle verwenden“ und dort „CABLE Input“ wählen.
