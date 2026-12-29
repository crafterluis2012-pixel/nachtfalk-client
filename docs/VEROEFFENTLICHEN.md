# Veröffentlichen

Alles läuft kostenlos über GitHub: Quellcode, Website und Downloads. Das Repository muss dafür öffentlich sein.

## 1. Projekt hochladen

1. Lege ein Konto auf [github.com](https://github.com) an und installiere [GitHub Desktop](https://desktop.github.com). Git selbst brauchst du dann nicht.
2. In GitHub Desktop: „File“ > „Add local repository“, Projektordner wählen, dann „create a repository“. Bei „Git ignore“ und „License“ jeweils „None“ lassen, beides liegt schon im Projekt.
3. Prüfe vor dem ersten Commit die Dateiliste. `backend/.env` und `*.sqlite` dürfen nicht auftauchen. `.gitignore` schließt sie aus.
4. „Commit to main“, dann „Publish repository“. Name: `nachtfalk-client`. Er wird Teil der Website-Adresse und hilft, dass man das Projekt findet. Dabei den Haken bei „Keep this code private“ entfernen.

## 2. Website einschalten

1. Auf GitHub im Repository: „Settings“ > „Pages“ > „Source“ auf „GitHub Actions“ stellen.
2. „Actions“ > „Website“ > „Run workflow“.
3. Die Seite liegt danach unter `https://DEIN-NAME.github.io/nachtfalk-client/`. Ab jetzt aktualisiert sie sich bei jeder Änderung im Ordner `website`.

Das Repository erkennt die Seite aus ihrer Adresse. Bei einer eigenen Domain trägst du es in `website/config.js` ein. Dort stehen auch die optionale Kontaktadresse und das Creator-Backend.

Je nach Land braucht eine öffentliche Website ein Impressum und eine Datenschutzerklärung. Beides hängt von deinen Angaben ab und liegt deshalb nicht bei.

### Über Google gefunden werden

Titel, Beschreibung, Vorschaubild und Sitemap erzeugt das Projekt selbst. Google nimmt neue Seiten aber erst nach Tagen oder Wochen auf. Schneller geht es so:

1. Öffne die [Google Search Console](https://search.google.com/search-console) und lege deine Website-Adresse als „URL-Präfix“ an.
2. Bestätige sie mit der HTML-Datei, die Google dir gibt. Leg die Datei in den Ordner `website` und lade sie hoch.
3. Reiche unter „Sitemaps“ `sitemap.xml` ein.
4. Trage die Website auf GitHub in der Projektbeschreibung ein („About“) und ergänze Themen wie `minecraft`, `minecraft-launcher` und `fabric`.

Einen bestimmten Platz in den Suchergebnissen kann niemand garantieren.

## 3. Version veröffentlichen

1. Trage deine Client-IDs und die Backend-Adresse in `launcher/app.config.json` ein (siehe [EINRICHTEN.md](EINRICHTEN.md)).
2. Setze die Version in `launcher/package.json` und ergänze den passenden Eintrag in `website/versions.json`.
3. Hochladen, dann auf GitHub „Actions“ > „Release“ > „Run workflow“.

GitHub baut Mod und Pakete für Windows, Linux und macOS, startet jedes Programm einmal und legt das Release samt Prüfsummen an. Schlägt Windows oder Linux fehl, wird nichts veröffentlicht. macOS kommt nachträglich dazu, sobald GitHub einen freien Mac hat. Die Website zeigt den Download danach von selbst. Installierte Launcher suchen beim Start und alle vier Stunden nach neuen Versionen und zeigen dann oben den Knopf „Update“. Unter Windows und beim AppImage installiert ein Klick die neue Version. Unter macOS und beim Linux-Archiv öffnet er die Download-Seite. Heißt dein GitHub-Projekt anders, passe `publish` in `launcher/package.json` an.

Lokal baust du das Windows-Setup mit `npm.cmd run dist`. Linux- und macOS-Pakete baut GitHub. Der Projektpfad darf dabei keine lange Zufallskennung (UUID) enthalten, sonst bricht der Bau ab. Ein Ordner wie `C:\Projekte\nachtfalk` passt.

## Was Nutzer beim ersten Start sehen

Windows und macOS warnen vor dem ersten Start. Bei macOS verschwindet die Warnung nur mit dem kostenpflichtigen Apple Developer Program. Für Windows gibt es eine kostenlose Möglichkeit: Quelloffene Projekte können einen Antrag bei der [SignPath Foundation](https://signpath.org) stellen. Ob sie dein Projekt annimmt, entscheidet sie selbst.

## Regeln, die du einhalten musst

- Minecraft-Dateien nie selbst verteilen. Der Launcher lädt sie direkt von Mojang.
- Der Name darf nicht so wirken, als käme das Projekt von Mojang. Der Hinweis „Kein offizielles Minecraft-Produkt“ bleibt auf Website und im Launcher stehen.
- Spotify erlaubt die freie Entwicklerstufe nur für nicht kommerzielle Projekte.
- Nur Sounds und Bilder veröffentlichen, an denen du die Rechte hast.
