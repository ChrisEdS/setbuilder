# Beitragen zu SETBUILDER

Danke fürs Mitmachen. Diese Skizze folgt dem Repo-Workflow. Produktverhalten steht in [README.de.md](README.de.md) und [docs/GUIDE.de.md](docs/GUIDE.de.md).

## Voraussetzungen

- Node.js 22 (wie in CI)
- npm
- GitHub-CLI `gh` für Issues und Pull Requests

```bash
npm install
npm test
npx tsc --noEmit
npm run lint
```

Einzelne Testdatei:

```bash
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --disable-warning=DEP0205 --import ./scripts/test-register.mjs --test --test-reporter=dot src/lib/example.test.ts
```

Einzelne Datei linten:

```bash
npx eslint src/lib/example.ts
```

`npm run build` nicht nur zur Typprüfung nutzen; dafür `npx tsc --noEmit`.

## Issue, Branch, Pull Request

1. Zuerst ein GitHub-Issue anlegen oder ein bestehendes wiederverwenden (`gh issue create`).
2. Branch vom aktuellen `main`:
   - Feature: `feat/#n-slug`
   - Fix: `fix/#n-slug`
   - `chore/#n-slug` ist für Wartung in Ordnung
3. Nicht auf `main` committen oder pushen. `main` nicht force-pushen.
4. Pull Request öffnen, im Body `Fixes #n`.
5. Quality-CI abwarten: `test`, `tsc`, `lint`, `build` müssen grün sein.
6. Merge erst nach ausdrücklicher Freigabe.
7. Tags `v*` erst nach einem expliziten Go. Desktop-CI läuft nur bei Tags.

Beispiel:

```bash
gh issue create --title "Kurzer Titel" --body "Was soll sich ändern und warum?"
git checkout main
git pull
git checkout -b feat/#123-kurze-beschreibung
```

## Was nicht ins Repo gehört

- Secrets, `.env`, `.env.local`
- `.tmp`-Screenshots
- Lockfiles nicht von Hand ändern; Abhängigkeiten über npm

## Oberfläche und Texte

- App-Code liegt unter `src/`.
- Neue SETBUILDER-Visualregeln gehören nach `src/app/ui-system.css`. `src/app/globals.css` bleibt unverändert, außer ein Fehler lässt sich dort nicht beheben.
- UI-Texte auf Deutsch und Englisch parallel halten.
- Stick-Status und nächster Schritt müssen zusammenpassen: der Satz nennt den Button, der auf dem Bildschirm steht.

## Desktop-Paket

Start und Signierung: [desktop/README.md](desktop/README.md).

## Lizenz

Beiträge stehen unter derselben [MIT-Lizenz](LICENSE) wie das Projekt. Hinweise zu essentia.js: [THIRD_PARTY.md](THIRD_PARTY.md).
