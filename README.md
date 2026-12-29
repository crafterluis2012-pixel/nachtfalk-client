# Nachtfalk Client

Launcher für Windows, Linux und macOS und Ingame-Mod für Minecraft: Java Edition, dazu ein Backend für Creator-Codes und eine Website.

## Starten

Du brauchst [Node.js](https://nodejs.org) ab Version 24. Dann genügt unter Windows ein Doppelklick auf `start-client.cmd` oder im Projektordner (unter Linux und macOS `npm` statt `npm.cmd`):

```powershell
npm.cmd ci
```

```powershell
npm.cmd start
```

Ohne weitere Einrichtung funktionieren Profile, Mods, HUD, Soundboard, Browser und Design. „Spielen“ übergibt das Profil an den offiziellen Minecraft Launcher. Er muss installiert und einmal gestartet worden sein. Vor der Änderung legt Nachtfalk eine Sicherung seiner Profildatei an (`launcher_profiles.json.nachtfalk-sicherung`).

Für den Direktstart, Spotify und Creator-Codes: [docs/EINRICHTEN.md](docs/EINRICHTEN.md).
Zum Veröffentlichen: [docs/VEROEFFENTLICHEN.md](docs/VEROEFFENTLICHEN.md).

## Tasten im Spiel

| Taste | Wirkung |
| --- | --- |
| `Ö` | Leiste mit Schaltern für alle Anzeigen, Browser, Soundboard und Musik |
| Umschalt rechts | HUD-Editor: Anzeigen verschieben, Größe ändern |
| `G` | Soundboard |

In Chat und Textfeldern reagieren die Tasten nicht. Ändern kannst du sie in den Minecraft-Optionen unter „Tastenbelegung“. Browser, Sounds und Musik brauchen den laufenden Launcher.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `launcher/` | Desktop-Programm (Electron, React, TypeScript) |
| `mod/` | Ingame-Mod (Java, Fabric) für Minecraft 26.4.1 |
| `backend/` | Creator-Codes und Admin-Bereich (Node mit SQLite oder Cloudflare Workers mit D1) |
| `website/` | Statische Website für GitHub Pages |
| `scripts/` | Logo, Website-Bilder, JDK für die Mod |

## Befehle

| Befehl | Wirkung |
| --- | --- |
| `npm.cmd start` | Launcher bauen und starten |
| `npm.cmd run dev` | Launcher mit automatischem Neuladen |
| `npm.cmd run backend` | Creator-Backend starten |
| `npm.cmd run website` | Website auf `http://127.0.0.1:4173` ansehen |
| `npm.cmd test` | Tests von Launcher und Backend |
| `npm.cmd run typecheck` | Typprüfung |
| `npm.cmd run dist` | Windows-Setup nach `launcher/release` bauen |
| `npm run dist:linux` | AppImage und Archiv bauen (auf einem Linux-Rechner) |
| `npm run dist:mac` | DMG bauen (auf einem Mac) |
| `node launcher/scripts/smoke.mjs <Programm>` | Prüft, ob ein gepacktes Programm startet |
| `node launcher/scripts/e2e.mjs <Fotoordner>` | Bedient den echten Launcher und prüft ihn |
| `node launcher/scripts/check-install.mjs 26.4.1 fabric` | Installiert Minecraft wirklich und prüft den Start |

### Mod bauen

Die fertige Mod liegt schon in `launcher/resources/mods`. Neu bauen musst du sie nur nach Änderungen. Das erste Skript lädt ein JDK 25 in den Ordner `.tools`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\setup-jdk.ps1
```

```powershell
$env:JAVA_HOME = "$PWD\.tools\jdk"; Set-Location mod; .\gradlew.bat runClientGameTest installToLauncher; Set-Location ..
```

Das startet Minecraft kurz, prüft Menü, HUD, Leiste und Soundboard und übergibt die Mod an den Launcher. Für eine neue Minecraft-Version änderst du `mod/gradle.properties` (samt `supported_versions`) und die Abhängigkeit in `fabric.mod.json`.

Starte diesen Test nicht gleichzeitig mit einem anderen Minecraft. Beide entpacken dieselben Dateien in den Temp-Ordner und können sich dabei stören.

## Was nicht geht und warum

- **iPhone und iPad:** Minecraft: Java Edition gibt es für iOS nicht. Damit fehlt dem Client das Spiel.
- **Minecraft ohne Lizenz:** Ist ausgeschlossen, es gibt keinen Offline-Modus.
- **Spotify ohne Premium steuern:** Spotify erlaubt das nicht. Der Titel wird trotzdem angezeigt.
- **Google-Anmeldung im eingebauten Browser:** Google sperrt sie. Der Knopf „Im Systembrowser öffnen“ hilft.
- **Sounds direkt ins Mikrofon:** Windows braucht dafür ein virtuelles Audiokabel, siehe Einrichtung.
- **Installation ohne Warnung:** Unter Windows ist dafür ein Signaturzertifikat nötig, für macOS eine kostenpflichtige Apple-Mitgliedschaft.

## Lizenz

Eigener Code: [MIT](LICENSE). Schriften: Barlow (SIL Open Font License). Die Mods des Leistungspakets werden nicht mitgeliefert, sondern bei Bedarf von Modrinth geladen und behalten ihre eigenen Lizenzen.

Kein offizielles Minecraft-Produkt. Nicht von Mojang oder Microsoft genehmigt oder mit ihnen verbunden.
