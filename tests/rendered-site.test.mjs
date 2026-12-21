import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test, { after } from "node:test";
import { configuration, startTestServer } from "../scripts/production.mjs";

const storage = await mkdtemp(join(tmpdir(), "gameson-render-"));
const config = resolve("dist/server/render-" + process.pid + ".json");
let server;
after(async () => {
  await server?.stop();
  await rm(config, { force: true });
  await rm(storage, { recursive: true, force: true });
});

async function render(path = "/", headers = {}) {
  if (!server) {
    await configuration(resolve("dist/server"), "https://gameson.test", config);
    server = await startTestServer(config, storage);
  }
  return fetch(server.url + path, { headers: { accept: "text/html", ...headers } });
}

test("inline scripts use only the nonce from the current proxy request", async () => {
  for (const nonce of ["904f8a77dc26a78a03466668a498d790", "b6c23bd1f2cbe94392de5c865fcf4207"]) {
    const response = await render("/catan", { "Content-Security-Policy": `script-src 'self' 'nonce-${nonce}'` });
    assert.equal(response.status, 200);
    const scripts = (await response.text()).match(/<script\b[^>]*>/g).filter(script => !script.includes("src="));
    assert.ok(scripts.length > 0);
    for (const script of scripts) assert.ok(script.includes(`nonce="${nonce}"`));
  }
});

test("rendert die Gameson-Spielauswahl", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>Gameson – Spieleabend\. Sofort\.<\/title>/i);
  assert.match(html, /Was spielt ihr heute\?/);
  assert.match(html, /IMPOSTER/);
  assert.match(html, /WERWOLF/);
  assert.match(html, /CATAN/);
  assert.match(html, /HIVE/);
  assert.match(html, /CORE BALL/);
  assert.match(html, /href="\/core-ball"/);
  assert.match(html, /href="\/hive"/);
  assert.match(html, /href="\/catan"/);
  assert.match(html, /App installieren/);
  assert.match(html, /href="\/datenschutz"/);
  assert.match(html, /href="\/nutzungsbedingungen"/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|SkeletonPreview/);
});

test("Jede Gameson-Seite hat genau eine Fußzeile mit beiden rechtlichen Links", async () => {
  const games = ["/imposter", "/werwolf", "/catan", "/catan/spectate", "/stadt-land-fluss", "/hive", "/core-ball", "/baintpall"];
  for (const path of ["/", "/datenschutz", "/nutzungsbedingungen", ...games]) {
    const response = await render(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    const footers = [...html.matchAll(/<footer\b[^>]*>([\s\S]*?)<\/footer>/g)]
      .map(([, footer]) => footer).filter(footer => footer.includes('aria-label="Rechtliches"'));
    assert.equal(footers.length, 1, path);
    for (const [url, label] of [["/datenschutz", "Datenschutz"], ["/nutzungsbedingungen", "Nutzungsbedingungen"]]) {
      const links = [...footers[0].matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].filter(([, , text]) => text === label);
      assert.equal(links.length, 1, path);
      assert.ok(links[0][1].includes(`href="${url}"`), path);
      if (games.includes(path)) {
        assert.match(links[0][1], /target="_blank"/, path);
        assert.match(links[0][1], /noopener/, path);
      }
    }
  }
});

test("Datenschutz und Nutzungsbedingungen sind ohne Anmeldung öffentlich erreichbar", async () => {
  for (const path of ["/datenschutz", "/nutzungsbedingungen"]) {
    const response = await render(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Zur Spielauswahl/);
    assert.match(html, /mailto:/);
    if (path === "/datenschutz") {
      assert.match(html, /Google/);
      assert.match(html, /Steam/);
      assert.match(html, /Rangliste/);
    }
  }
});

test("rendert Imposter und Werwolf als eigene Spiele", async () => {
  const imposter = await render("/imposter");
  assert.equal(imposter.status, 200);
  assert.match(await imposter.text(), /Lobby erstellen/);
  const werewolf = await render("/werwolf");
  assert.equal(werewolf.status, 200);
  const html = await werewolf.text();
  assert.match(html, /Wie möchtet ihr/);
  assert.match(html, /Lobby erstellen/);
  assert.match(html, /Ein Gerät/);
});

test("rendert HIVE mit eigener Route und den vorhandenen Spielmodi", async () => {
  const response = await render("/hive"); assert.equal(response.status, 200);
  const html = await response.text(); assert.match(html, /HIVE/); assert.match(html, /HIVE wird geladen/);
});

test("rendert Core Ball und nimmt die lokale Route in den PWA-Cache auf", async () => {
  const response = await render("/core-ball"); assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Core Ball – Gameson/); assert.match(html, /Core Ball wird geladen/);
  const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(serviceWorker, /"\/core-ball"/);
});

test("liefert ein installierbares deutsches PWA-Manifest", async () => {
  const manifest = JSON.parse(await readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "Gameson – Spieleabend. Sofort.");
  assert.equal(manifest.short_name, "Gameson");
  assert.equal(manifest.lang, "de");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512"]);
  assert.deepEqual(manifest.shortcuts.map((shortcut) => shortcut.url), ["/imposter", "/werwolf", "/catan", "/stadt-land-fluss", "/hive"]);
});

test("nutzt robuste Spielnavigation und getrennte Offline-Seiten", async () => {
  const homeSource = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");
  const imposterSource = await readFile(new URL("../app/imposter/page.tsx", import.meta.url), "utf8");
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(homeSource + imposterSource + werewolfSource, /from ["']next\/link["']/);
  assert.match(homeSource, /<a className="library-card imposter-library-card" href="\/imposter">/);
  assert.match(homeSource, /<a className="library-card werewolf-library-card" href="\/werwolf">/);
  assert.match(serviceWorker, /cache\.put\(url\.pathname, copy\)/);
  assert.match(serviceWorker, /caches\.match\(url\.pathname\)/);
});

test("macht Werwolf-Schalter vollständig antippbar", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(css, /\.switch-row input \{[^}]*inset:0;[^}]*width:100%;[^}]*height:100%;/);
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  assert.match(werewolfSource, /online-witch-heal/);
  assert.match(werewolfSource, /audioMode/);
});

test("nutzt lesbare Typografie und vermeidet erzwungene Werwolf-Umbrüche", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  assert.match(css, /h1,h2,h3\s*\{[^}]*text-wrap:balance;/);
  assert.match(css, /\.page-intro p,[^{]+\{[^}]*line-height:1\.65;/);
  assert.match(css, /\.wolf-phase\s*\{[^}]*margin-inline:-20px;/);
  assert.match(css, /@media\(max-width:420px\)/);
  assert.match(werewolfSource, /<h1>Wie möchtet ihr<br \/>spielen\?<\/h1>/);
  assert.doesNotMatch(werewolfSource, /WER<br\s*\/>WOLF/);
});

test("gruppiert die Online-Lobbys nach spielbereiten und nicht bereiten Personen", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const imposterSource = await readFile(new URL("../app/imposter/page.tsx", import.meta.url), "utf8");
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  assert.match(imposterSource, /const readyPlayers = indexedPlayers\.filter/);
  assert.match(imposterSource, /const waitingPlayers = indexedPlayers\.filter/);
  assert.match(imposterSource, /Online &amp; spielbereit/);
  assert.match(imposterSource, /Nicht bereit/);
  assert.match(werewolfSource, /const readyPlayers = indexedPlayers\.filter/);
  assert.match(werewolfSource, /const waitingPlayers = indexedPlayers\.filter/);
  assert.match(werewolfSource, /wolf-ready-players/);
  assert.match(werewolfSource, /Gerade offline/);
  assert.match(werewolfSource, /player-presence/);
  assert.match(werewolfSource, /player\.online \? "Online" : "Offline"/);
  assert.match(werewolfSource, /aria-label={`\$\{player\.name\} aus dem Dorf entfernen`}/);
  assert.match(css, /\.player-groups\s*\{/);
  assert.match(css, /\.player-group-heading\.is-ready/);
  assert.match(css, /\.player-group-heading\.is-waiting/);
  assert.match(css, /\.player-group-empty\s*\{/);
  assert.match(css, /\.player-chip\s*\{[^}]*grid-template-columns:44px minmax\(0,1fr\) auto auto;/);
  assert.match(css, /\.player-presence\.is-ready/);
  assert.match(css, /\.player-presence\.is-offline/);
});

test("kennzeichnet die manuellen Übergänge für den Host eindeutig", async () => {
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../app/api/werwolf/route.ts", import.meta.url), "utf8");
  // The host-only discussion action is exercised with rendered states in werewolf-ui.test.mjs.
  assert.match(werewolfSource, /state\.lobby\.phase === "dawn" && state\.lobby\.resolutionSource === "day"/);
  assert.match(werewolfSource, /Du leitest die Runde/);
  assert.match(werewolfSource, /zuerst ihre Bereitschaft zu bestätigen/);
  assert.match(werewolfSource, /Bereit für die Nacht/);
  assert.match(routeSource, /resolutionSource: lobby\.resolution_source/);
  assert.match(css, /\.host-night-cue\s*\{[^}]*border:2px solid #f47718;/);
  assert.match(werewolfSource, /label="Abstimmung starten"/);
  assert.match(css, /\.host-phase-frame\s*\{[^}]*border:4px solid #ff8a24;/);
  assert.match(css, /@keyframes host-phase-pulse/);
});

test("sperrt Spielstart und Morgengrauen bis jede Person selbst bestätigt", async () => {
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../app/api/werwolf/route.ts", import.meta.url), "utf8");
  assert.match(werewolfSource, /Meine Rolle öffnen/);
  assert.match(werewolfSource, /post\("acknowledge_role"/);
  assert.match(werewolfSource, /post\("wake_up"/);
  assert.match(routeSource, /phase = 'role_reveal'/);
  assert.match(routeSource, /if \(phase === "role_reveal"\) return allPlayers/);
  assert.match(routeSource, /if \(phase === "dawn"\) return players/);
  assert.match(routeSource, /\["role_reveal", "dawn"\]\.includes\(lobby\.phase\)/);
  assert.match(routeSource, /awake_\$\{lobby\.resolution_source/);
});

test("zeigt der Seherin die erkannte Rolle vor der nächsten Nachtphase", async () => {
  const werewolfSource = await readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../app/api/werwolf/route.ts", import.meta.url), "utf8");
  assert.match(werewolfSource, /Ergebnis gelesen/);
  assert.match(werewolfSource, /state\.actionResult\.seenLabel/);
  assert.match(werewolfSource, /post\("acknowledge_seer_result"/);
  assert.match(routeSource, /if \(lobby\.phase === "seer"\) return reply\(\{ ok: true \}\)/);
  assert.match(routeSource, /action === "acknowledge_seer_result"/);
});

test("zeigt vollständige öffentliche Abstimmungen und Rollen ausgeschiedener Personen im Werwolf-Dashboard", async () => {
  const [werewolfSource, routeSource, schemaSource, css] = await Promise.all([
    readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/werwolf/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  const beginNightSource = routeSource.slice(routeSource.indexOf("async function beginNight"), routeSource.indexOf("async function nextNightPhase"));
  assert.doesNotMatch(beginNightSource, /DELETE FROM werewolf_votes/);
  assert.match(routeSource, /publicVoteHistory/);
  assert.match(routeSource, /v\.phase IN \('mayor_vote', 'day_vote', 'runoff'\)/);
  assert.match(routeSource, /weight = excluded\.weight/);
  assert.match(schemaSource, /weight: integer\("weight"\)\.notNull\(\)\.default\(1\)/);
  assert.match(werewolfSource, /Dorfübersicht/);
  assert.match(werewolfSource, /Ausgeschieden · \$\{ROLE_INFO\[player\.role\]\.label\}/);
  assert.match(werewolfSource, /Wer hat wen gewählt\?/);
  assert.match(werewolfSource, /vote\.weight > 1/);
  assert.match(css, /\.vote-statistics\s*\{/);
  assert.match(css, /\.village-roster>div\.is-dead/);
});

test("signalisiert Opfern ihre Todesart und zeigt sie öffentlich als Symbol", async () => {
  const [werewolfSource, routeSource, schemaSource, css] = await Promise.all([
    readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/werwolf/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(werewolfSource, /function VictimDeathAlert/);
  assert.match(werewolfSource, /setTimeout\(\(\) => setVisible\(false\), 10000\)/);
  assert.match(werewolfSource, /cause-\$\{cause\}/);
  assert.match(werewolfSource, /cause === "wolf_attack"/);
  assert.match(werewolfSource, /cause === "witch_poison"/);
  assert.match(werewolfSource, /<DeathCauseList causes=\{player\.deathCauses\} compact/);
  assert.match(css, /\.role-reveal-list>div>span\{display:grid;place-items:center;/);
  assert.doesNotMatch(css, /\.role-reveal-list span\{display:grid;place-items:center;/);
  assert.match(css, /\.result-player-meta\s*\{[^}]*display:flex;[^}]*align-items:center;/);
  assert.match(routeSource, /cause: "hunter_shot"/);
  assert.match(routeSource, /villageConsequence \? \["heartbreak", "village_vote"\] : \["heartbreak"\]/);
  assert.match(werewolfSource, /villageConsequence \? \["heartbreak", "village_vote"\] : \["heartbreak"\]/);
  assert.match(routeSource, /deathMatchNumber: item\.death_match_number/);
  assert.match(schemaSource, /deathCauses: text\("death_causes"\)/);
  assert.match(css, /@keyframes victim-death-pulse/);
  assert.match(css, /\.victim-death-frame\s*\{[^}]*border:5px solid #ff293d;/);
});

test("verdichtet den blutigen Dorfrand nach jedem gemeinschaftlich verursachten Tod", async () => {
  const [werewolfSource, css] = await Promise.all([
    readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(werewolfSource, /function VillageGuiltFrame/);
  assert.match(werewolfSource, /data-village-kills=\{count\}/);
  assert.match(werewolfSource, /aria-hidden="true"/);
  assert.match(werewolfSource, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.equal(werewolfSource.match(/<VillageGuiltFrame count=\{villageKillCount\} \/>/g)?.length, 3);
  assert.match(werewolfSource, /village-guilt-summary/);
  assert.match(css, /\.village-guilt-frame\s*\{[^}]*position:fixed;[^}]*pointer-events:none;/);
  assert.match(css, /--village-blood-depth/);
  assert.doesNotMatch(css, /--village-blood[^;]*(?:calc\([^)]*\*|\*[^)]*\))/);
  assert.match(css, /@media\(forced-colors:active\)/);
});

test("hält zentrale UI-Rückmeldungen, Dialoge und mobile Aktionen zugänglich", async () => {
  const [homeSource, imposterSource, werewolfSource, css] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/imposter/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(homeSource, /aria-controls="gameson-install-dialog"/);
  assert.match(homeSource, /event\.key === "Escape"/);
  assert.match(imposterSource, /const activeNotice = notice/);
  assert.match(werewolfSource, /const activeNotice = notice/);
  assert.match(imposterSource + werewolfSource, /role="alert" aria-live="assertive"/);
  assert.match(werewolfSource, /function ModalSheet/);
  assert.match(imposterSource, /<GameDialog theme="imposter"/);
  assert.match(imposterSource + werewolfSource, /Lokales Spiel – kein Internet nötig/);
  assert.match(werewolfSource, /game-floating-actions/);
  assert.match(werewolfSource, /<TabsTrigger value="village"/);
  assert.match(werewolfSource, /<TabsTrigger value="votes"/);
  assert.match(werewolfSource, /victim-death-dismiss/);
  assert.match(werewolfSource, /survival-badge/);
  assert.match(css, /\.connection-pill\.local/);
  assert.match(css, /\.wolf-sticky-action/);
  assert.match(css, /\.settings-sheet \.role-selector\s*\{[^}]*max-height:none;/);
  assert.match(css, /\.library-card\s*\{[^}]*min-height:330px;/);
});

test("fragt beim Start aus der Spielauswahl nach einer gespeicherten Online-Runde", async () => {
  const [imposterSource, werewolfSource, catanSource, sessionSource, entrySource, css] = await Promise.all([
    readFile(new URL("../app/imposter/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/werwolf/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/catan/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/game-session.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/game-entry.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  for (const [source, theme] of [[imposterSource, "imposter"], [werewolfSource, "werewolf"], [catanSource, "catan"]]) {
    assert.match(source, /startup\.kind === "choose"/, theme);
    assert.match(source, /startup\.kind === "resume"/, theme);
    assert.match(source, new RegExp(`<ResumeSessionDialog theme="${theme}" lobby=\\{storedLobby\\} onResume=\\{resumeStoredSession\\} onDiscard=\\{discardStoredSession\\} />`), theme);
  }
  assert.match(sessionSource, /export const RESUME_DISCARD_SECONDS = 4;/);
  assert.match(entrySource, /onEscapeKeyDown=\{\(event\) => \{ event\.preventDefault\(\); setRemaining\(null\); \}\}/);
  assert.match(css, /@keyframes resume-drain/);
  assert.match(css, /\.resume-countdown-bar span \{[^}]*animation:resume-drain 4s linear forwards;/);
});

test("zeigt wartende Catan-Lobbys im selben Netzwerk und nur freigegebene laufende Runden weltweit", async () => {
  const [catanSource, routeSource, schemaSource, dbSource, css] = await Promise.all([
    readFile(new URL("../app/catan/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/catan/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/schema.ts", import.meta.url), "utf8"),
    readFile(new URL("../db/index.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/catan/catan.css", import.meta.url), "utf8"),
  ]);
  assert.match(catanSource, /\/api\/catan\?nearby=1/);
  assert.match(catanSource, /In deiner Nähe/);
  assert.match(catanSource, /Lobby in der Nähe anzeigen/);
  assert.match(catanSource, /Zuschauen erlauben/);
  assert.match(catanSource, /Zuschauen ist ausgeschaltet/);
  assert.match(catanSource, /Laufende Runden/);
  assert.doesNotMatch(catanSource, /Lobbyübersicht öffnen/);
  assert.match(catanSource, /setInterval\(load, 10000\)/);
  assert.match(routeSource, /searchParams\.get\("nearby"\) === "1"/);
  assert.match(routeSource, /discoverable = 1 AND game IS NULL AND network_hash IN \(\?, \?\)/);
  assert.match(routeSource, /discoverable = 1 AND spectators_allowed = 1 AND game IS NOT NULL/);
  assert.match(dbSource, /ALTER TABLE catan_lobbies ADD COLUMN spectators_allowed INTEGER DEFAULT 0 NOT NULL/);
  assert.match(schemaSource, /networkHash: text\("network_hash"\)\.notNull\(\)\.default\(""\)/);
  assert.match(dbSource, /ALTER TABLE catan_lobbies ADD COLUMN network_hash TEXT DEFAULT '' NOT NULL/);
  assert.match(css, /\.catan-theme \.nearby-list button \{/);
});

// Every lobby uses the same chrome: one window shape, one settings entry, one way out – themes stay untouched.
test("baut Fenster, Einstellungen und das Verlassen in allen Lobbys gleich auf", async () => {
  const files = ["app/imposter/page.tsx", "app/werwolf/page.tsx", "app/catan/page.tsx", "app/stadt-land-fluss/page.tsx"];
  const sources = await Promise.all(files.map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")));
  const [css, entrySource, slfUi] = await Promise.all([
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../components/game-entry.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/stadt-land-fluss/game-ui.tsx", import.meta.url), "utf8"),
  ]);
  for (const [index, source] of sources.entries()) {
    const game = files[index];
    assert.doesNotMatch(source, /window\.(confirm|alert|prompt)\(/, game);
    assert.match(source, /<LobbyToolbar /, game);
    assert.match(source, /<LobbyLeaveButton /, game);
    assert.match(source, /<LobbyInviteDialog theme="/, game);
    for (const dialog of source.match(/<DialogContent className="[^"]*"/g) ?? []) assert.match(dialog, /game-dialog/, `${game}: ${dialog}`);
  }
  assert.match(entrySource, /gameDialogClass = \(theme: GameTheme, extra = ""\) => `\$\{DIALOG_THEME_CLASS\[theme\]\} game-dialog \$\{extra\}`\.trim\(\)/);
  for (const dialog of slfUi.match(/<DialogContent className="[^"]*"/g) ?? []) assert.match(dialog, /game-dialog/, dialog);
  assert.match(css, /@media \(max-width:600px\) \{[^}]*\.game-dialog \{[^}]*bottom:0;/);
  assert.match(css, /\.game-accept-action \{[^}]*background:var\(--game-accept\);/);
  assert.match(css, /\.game-danger-action \{[^}]*background:var\(--game-danger\);/);
  assert.match(css, /\.werewolf-theme \{ --game-accept:var\(--wolf-gold\);/);
});
