# Gameson

**Spieleabend. Sofort.** German games for your next games night, played on
phones, computers or one shared device. No accounts are required. Gameson is an
installable web app with online lobbies, private player views and local play.

The optional [Gameson profile and social sign-in](docs/social-login.md) lets
players collect **online Catan wins** privately. Public ranking and photo
display require separate choices in the profile. Existing accounts start
private as well. Guests can sign in later and claim wins from the same
browser for up to 365 days. Other games and local Catan remain unranked.

[Games](#games) · [Run locally](#run-locally) · [Development](#development) · [Hosting](#ubuntu-hosting-with-https) · [Artwork](assets/catan/README.md)

![Gameson game library with HIVE, Imposter, Werwolf, Catan and Stadt Land Fluss](docs/images/gameson-home.jpg)

## Games

| Game | Players | Modes | Route |
| --- | --- | --- | --- |
| **BAINTPALL** | 2–8 | Online 3D paintball, free-for-all or two teams, on phone and desktop | `/baintpall` |
| **CORE BALL** | 2–8 | Cooperative or competitive, online or one shared device | `/core-ball` |
| **HIVE** | 2 | Online or one shared device | `/hive` |
| **Imposter** | 3–22 | Online or one shared device | `/imposter` |
| **Werwolf** | 3–22 | Online or one shared device | `/werwolf` |
| **Die Siedler von Catan** | 2–8 online, 2–4 on one device | Online or one shared device | `/catan` |
| **Stadt Land Fluss** | 2–22 | One device per player, online | `/stadt-land-fluss` |

Online players join through invitation links, QR codes, lobby codes or group
names. Public waiting rooms with open seats are listed worldwide. Hosts can
hide their rooms from discovery and share codes or links instead. The home
screen offers installation as a PWA.
Local games work offline after their pages and assets have been loaded online;
Catan, HIVE and Core Ball also save local progress after every move. Keep local Imposter
and Werwolf games open: reloading resets the current match. Online games require
a connection to the server.

### Baintpall

The host chooses free-for-all or two teams and can set a point target. The
automatic target uses the number of players and the game mode. Team mode
assigns newcomers to the smaller team. Players can switch their own team in
the lobby, including for uneven matches. Once a round starts, the roster and
settings are fixed for the round. Guests can wait in the room for the next round.

Kistenhof and Gänge suit 2–4 players. Lagerhalle and Doppelhof offer more space
and routes for 4–8. Players choose Einzelschuss, Schnellfeuer or Streu in the
lobby. Schnellfeuer keeps firing while the fire control is held. The minimap
shows the arena, your position and your teammates in team mode.
On mobile, drag the left joystick to move and swipe on the right to aim.

### CORE BALL

Tap to attach a ball to a rotating circle without touching an existing ball.
Everyone shares the circle; only the active player can shoot. Completing a
level or colliding passes play to the next seat. After a successful shot, the
active player can hand off to anyone else. Rotation pauses at every handoff
until the new player presses **Bereit**.

Cooperative groups try to finish as many levels as possible. In competitive
play, each successful shot earns a provisional point; a completed level banks
those points, while a collision discards the level's contributions and restarts
the same level. The host ends an online match explicitly; on a shared device,
the group can end it. Unfinished points are discarded and tied leaders share
the victory. There is no timer or final level.

The deterministic rotation adds speed modulation and direction changes as
levels progress, with at most eight initial balls and sixteen new balls.
Shots land after 150 ms. Server-authoritative online actions use synchronized
tap timestamps, revision guards and idempotent command receipts. Authenticated
WebSockets push changes; reconnecting clients reconcile through HTTP. The host
can explicitly skip an absent player without losing balls or contributions.
Reloading a local match restores it paused; online reloads restore the current
server state.

### Catan in play

**Lobby beitreten** shows public waiting lobbies worldwide. Spectating starts disabled,
including for existing saves. The host can enable **Zuschauen erlauben** in
the lobby or during play. Players see a notice when that setting changes.
A new round or host change resets permission. Revoking permission stops
spectator updates even for someone with a direct link.

With spectating enabled, a visible running game appears worldwide while at
least one player has an authenticated WebSocket with a recent heartbeat.
A hidden game requires its code or invitation link. Spectators see round
names and public moves without taking a seat. Hands stay private.

![Catan island with painted terrain, harbors, buildings and the resource hand](docs/images/catan-board.jpg)

The island uses hand-painted terrain and building atlases. One sharp sea image
is continuously distorted on the GPU, with camera parallax while panning and
zooming. Reduced motion keeps a still background. The screenshot shows a sample
position using the real game components; the artwork and original generation
prompts are documented in [Catan artwork](assets/catan/README.md).

Detailed 3D is the default for players and spectators. Devices without WebGL 2
start in 2D. The gear above the center-map control opens **Einstellungen**.
The browser remembers the last view you chose across tabs, reloads and future
matches, including local games. A check mark identifies the current view.

| Icon | Island view |
| --- | --- |
| Cube | Detailed 3D with dynamic shadows |
| Pyramid | Simplified 3D with fewer polygons and a smaller drawing buffer |
| Map | Animated 2D |
| Battery | Still 2D with island life and moving water off |

The browser also remembers your map design, 3D time of day, animation, sound
and interaction preferences. Choose **Automatisch** for the design or time to
follow each lobby's defaults again. **Auf Standard zurücksetzen** at the bottom
of **Einstellungen** restores all eight personal settings in this browser.
Saved games, sessions and lobby rules stay intact.

**Lebendige Insel** and **Bewegtes Wasser** control the two 3D animations
independently. The sea stays frozen in winter.
In detailed 3D, wind waves reflect the sky and sunlight. The shallows show
refracted light on the sand and shadows from boats and piers. Simplified 3D
keeps the faceted waves. Both views follow the island's actual coastline.
Dense evergreen woods and bright open sheep pastures distinguish wood from
wool. A gap in a forest or mountain ridge opens for the robber and closes
when the piece moves on.

Both 2D modes share a flat WebGL 2 scene. A drag moves the camera over
resident geometry and textures. Transparent targets preserve native keyboard,
screen reader and touch controls. The battery view redraws on changes and
brief dice feedback. Opening a menu pauses decorative animation.

An automatic switch to 2D after a graphics failure leaves your saved view
unchanged. If WebGL 2 is unavailable or the context is lost, the static SVG map
takes over. A browser restoration signal allows one automatic return per match
and tab, after the island is visible, unlocked and free of input. The first
complete frame replaces the fallback. A second loss leaves SVG active.

Drag the board in any direction. Pinch, scroll or press + and − to zoom.
In 3D the camera lowers from 48° to 40° as you approach the ground. Panning tilts it
back toward the island center by at most 5.5° sideways and 2° vertically.
The WebGL scene and SVG targets share a projection and a single game state.
The renderer loads on demand. The 36 individual ground textures can be
regenerated with `node scripts/catan-ground.mjs`.

### HIVE

The 22-piece base game includes queens, beetles, grasshoppers, spiders and ants.
The rules engine enforces the fourth-turn queen deadline, one connected hive,
sliding gates, stack control, exact spider paths and straight grasshopper jumps.
Legal targets and a move preview appear before confirmation. Tapping a beetle
stack reveals its layers; selecting a blocked piece explains the relevant rule.

Pan, zoom or fit the board; resign, offer a draw or start a rematch with swapped
colors. Local players can undo a turn by mutual agreement. The six-exercise
[tutorial](app/hive/page.tsx) at `/hive?tutorial=1` uses separate practice
positions and preserves the saved game. Rules reference: [Gen42 HIVE](https://www.gen42.com/product/hive/).

### Imposter

Players receive related but different secret words, give clues and vote for the
suspected imposters. Choose a themed word pool, family or adult content, or add
custom word pairs. The number of imposters is configurable. On a shared device,
private cards stay hidden between players; online, each person receives their
own assignment.

The built-in word pool in `lib/game.ts` contains 1,020 curated pairs: 120 in
each of the six family categories and 100 in each of the three adult categories.
Pairs connect different subjects through shared situations, functions or sensory
properties. Imposter words allow several plausible guesses; close variants and
shared word stems are avoided. Categories follow the crew word, and adult crew
words include explicit sexual vocabulary. Family mode excludes all adult pairs.
Adult mode with the random pool mixes both ratings; choose an adult category
for an exclusively 18+ round.

### Werwolf

The app guides the group through private role reveals, night actions,
discussion, mayor elections and village votes. Wolf counts and additional roles
are configurable. Available roles include the seer, witch, hunter, cupid, thief,
healer, piper, wild child, elder, scapegoat and white werewolf.

Recorded announcements accompany the phases, with configurable audio modes and
pauses between announcements. Active recordings live in
[public/audio/werwolf](public/audio/werwolf/); unused source recordings are
explained in the [audio archive](assets/audio/werwolf-unused/README.md).

### Die Siedler von Catan

Before starting an online match, the lobby host can select Automatic or a
specific group size of 2–4, 5–6 or 7–8. Automatic follows the number of players
in the lobby. A manual selection sets the minimum to start and the maximum
number of places. Two players use the same rules, default island and card
supplies as three or four. The larger groups use bigger maps and larger card supplies.

The base game freely randomizes terrain, number tokens and coastal harbor
positions with cryptographic randomness. The usual 19-hex shape and terrain,
number and harbor inventories stay fixed; larger resource clusters and adjacent
6/8 tokens are allowed. All nonoverlapping harbor placements have the same
chance. Every rejected map is drawn independently, without balancing filters,
templates or forced differences from the previous map.

The base game includes snake-order setup, resource production, limited bank and
pieces, player and harbor trading, the robber, discards, stealing, all 25
development cards and both special awards. The victory target is selectable
from 8 to 15, default 12; choose 10 for the original target.

Every new online or local match starts with a map vote. Each player accepts or
rejects the terrain, numbers and harbors; the result is evaluated after everyone
has voted. A majority accepts the map, while rejection immediately generates a
new map of the same size and clears the ballots. On a tie the lobby host chooses
whether to accept or generate another map. On a shared device, players vote in
name-entry order and the first entered player decides ties. Votes are visible,
final and saved across reloads. By default there is no timeout or reroll limit.
Setup starts only once the map is accepted.

Online lobbies show who is connected and who has pressed **Ich bin bereit**.
Readiness is advisory and resets when the host changes the lobby settings.
Players who signed in before creating or joining a lobby can use **Meine
Onlinepartien** on another device. Resuming replaces the previous device's
credential. Guests keep their seat through their original browser session.

Two optional settings are off by default and stay fixed during a match.

- **Zugtimer** gives each turn 60, 90, 120 or 180 seconds. Each map ballot,
  tie decision, founding settlement with its road, and group discard gets a
  separate countdown. The first ballot allows 20 extra seconds for the update
  notice. Missing votes count as acceptance. On expiry the server completes
  mandatory actions and ends the turn without making optional purchases.
- **Bot-Vertretung** takes over after 90 seconds without contact, starting
  no earlier than 90 seconds into the match. The bot uses its own hand and
  public board information. It can trade with the bank, play cards and build.
  Reconnecting returns control to the player. Automation stops when the whole
  table is offline and checks for overdue actions when a player returns.

From the first ballot onward, opening the online indicator allows each player
to vote to end the match or withdraw their vote. A majority of all seats
returns the group to the lobby without recording a win. Spectator access resets.

Online hands and deck order stay on the server. Atomic revisions validate
updates; authenticated WebSockets deliver confirmed moves to connected players.
Clients refresh presence every 15 seconds and fall back to 2.5-second HTTP
polling while reconnecting. A seat appears offline after 45 seconds without
contact. Presence updates keep the game revision and animations intact.
Local games hide private hands when passing the device.

The five areas—Island, Cards, Build, Trade and Overview—keep the current action
and resource hand available. The map supports drag, pinch zoom, centering and
fullscreen. Select building and robber positions directly on the island.
Construction and trades require explicit confirmation. Normal phase
changes preserve the chosen area and unfinished inputs; new required tasks or
incoming offers open the relevant area.

<details>
<summary>More Catan interface details</summary>

- Tap a resource in the hand to see its exchange rate, offer it, request it,
  or prepare a bank trade. Build shows exactly what is missing and can fill
  in a request for those quantities. Choose a recipient and review before sending.
- The gear menu has two optional device preferences under **Bedienung**.
  **Zugende absichern** requires a 0.7-second hold on **Zug beenden**.
  **Vibration** gives a short pulse when you receive resources, build, buy a
  card, get a trade offer or start your turn. Both settings default to on for
  touch-first devices and off for mouse users. Saved choices take precedence.
  Vibration is only available in browsers that support it.
- A three-step setup guide explains placement and production probabilities. It
  can be skipped or reopened during setup.
- Development cards are grouped by type and availability; an older playable
  copy is preferred. Required discards replace the card list with quantity rows.
- Bank trades preview both resources, the harbor rate and affected stocks.
  Player offers use signed quantities. Closing the menu clears unsent input.
  Incoming offers expose accept, decline and counteroffer actions.
- Resource gains and payments appear in a private activity history. Trade
  changes are grouped, and unread receipts remain available on the next visit.
- Confirmed roads unroll over 700 ms; settlements and city upgrades rise over
  750 ms. Hidden views, restored games and reduced motion show finished pieces.
  Local setup roads allow an 800 ms transition before the next handoff.
- The sea pauses when the island or document is hidden. Its wave cycle lasts
  4.5 seconds; movement strength and camera parallax are separate settings.
- Island atmosphere adds drifting clouds and land shadows, coastal
  surf, occasional sailing boats and larger pirate ships with wakes, gull flocks,
  offshore fog and desert dust. Connected woods and grain fields sway in successive gusts;
  broad sea reflections drift over 45 seconds. Cloud sizes stay legible in the
  overview and bounded while zooming. Reduced motion stops these effects.
  Camera gestures in 2D freeze movement without resetting cloud or fog positions.
- Optional resource sounds play for gains or field inspection. They start
  disabled and work offline. The wood sound uses the complete user-provided
  `Wood Planks Falling Sound - Sound Effects_.ogg`, converted to
  [MP3](public/audio/catan/v1/resource-wood-planks-gain.mp3).

</details>

### Stadt Land Fluss

Players write simultaneously in 2–12 custom columns, across 1–20 rounds with
an optional 15–1800 second timer. Defaults are Stadt, Land, Fluss, Tier and Beruf,
five rounds and 120 seconds. The host can change columns between rounds and
change or disable the timer during a round.

Answers autosave with per-player sequences; only the player's own answers are
returned during writing. The server enforces deadlines, and reloading restores
saved answers plus newer local drafts. Answers must reach the server before the
deadline; outstanding saves are shown in the UI.

During review, players can dispute answers and change their votes. A majority
of cast votes decides; ties accept an answer. Empty or wrong-initial answers
score 0, accepted duplicates 5, unique answers 10, and the only accepted answer
in a column 20. Each round uses a fresh letter, and the scoreboard retains all
rounds.

## Run locally

Requirements: **Node.js ≥22.24.0**, Python 3, npm and Git. The app uses React, TypeScript
and vinext/Vite with a Cloudflare Worker runtime and the `DB` D1 binding. Local
Worker data is stored under `.wrangler/state/`, which is ignored by Git.

To start a development server from a checkout, run

```bash
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). For a different development port:

```bash
npm run dev -- -p 3001
```

The [runtime schema bootstrap](db/index.ts) creates game tables and adds
missing columns. Manual SQL migrations are unnecessary for local play.

To preview the built Worker locally, stop the development server and run:

```bash
npm run build
npx wrangler dev --config dist/server/wrangler.json --local --persist-to .wrangler/state --ip 127.0.0.1 --port 3000
```

## Development

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server with the local Worker/D1 runtime |
| `npm run build` | Production client and Worker build in `dist/` |
| `npm test` | Production build followed by automated tests |
| `npm run lint` | Source checks |
| `npm run test:catan:demo` | Visible, slow Playwright Catan match with real random map and audio |
| `npm run test:catan:demo:1` | One visible player view; the other two players run headless |
| `npm run test:catan:demo:3` | All three player views visible (same as the default demo) |
| `npm run db:generate` | Generate Drizzle migration SQL; does not apply it |

The tests cover game rules, APIs, sessions, UI rendering, map controls, realtime
updates and Ubuntu setup behavior.

After building, start `node tests/catan-ux-preview.mjs`. In another terminal,
run `node tests/catan-webgl-browser.mjs --measure` to check both 2D modes,
the first moved pixels, uploads, idle draws and context recovery. Run
`node tests/catan-2d-browser.mjs` for gestures in the SVG fallback. Set
`CATAN_QA_BROWSER=webkit` to repeat either check in Playwright WebKit.
See the [2D measurements and device procedure](docs/catan-2d.md).

Run `node tests/catan-3d-browser.mjs` against the same preview. It exercises the three
board sizes, view switching, construction, zoom, missing textures and WebGL loss.
Screenshots are saved in `.wrangler/catan-3d/`. Run
`node tests/catan-refinement-performance.mjs measure-3d live --quick` to compare
the largest board in both seasons and 3D views on desktop and phone viewports.
Omit `--quick` to measure all sizes. The report identifies the graphics renderer.

Against a running local Worker, use `node tests/catan-local-view-browser.mjs`
and `node tests/catan-spectator-browser.mjs` for handoffs and live spectators.
Each accepts a local server URL as its first argument. Set
`CATAN_DEMO_MIXED_VIEWS=1` for the live demo to play with three different views
and reconnect one seat before map voting.

For deterministic atmosphere previews, run
`CATAN_QA_FIXTURE=catan-atmosphere.tsx node tests/catan-ux-preview.mjs`, then
`node tests/catan-atmosphere-browser.mjs` in another terminal. This checks normal
motion at zoom 1, 3 and 6 on four screen sizes, fullscreen, scenery click-through,
motion preferences and independent artwork failures. Screenshots are written to
the ignored `.wrangler/catan-atmosphere/` directory.

### Core Ball browser check

With the development server running on port 3000 and Playwright's Chromium
available, run `node tests/core-ball-browser.mjs`. The check uses five isolated
phone-sized browser sessions and a separate shared-device game. It exercises
real UI handoffs, readiness, reloads, results, clock skew, added network latency
and HTTP fallback when WebSockets are unavailable. Screenshots are saved under
`.wrangler/core-ball-browser/`. `CORE_BALL_BROWSER_URL` selects another local
development URL.

### Baintpall browser check

With the development server running and Playwright's Chromium installed, run
`node tests/baintpall-browser.mjs`. The check covers lobby discovery, a live
desktop and touch duel, and a four-player lobby with map and marker selection,
minimap visibility and held rapid fire. Pass a local URL as the first argument
to use a different port.

Run `node tests/baintpall-eight-player.mjs` against the same development server
for the full-room check. It uses four desktop and four touch-emulated Chromium
sessions to play both larger arenas, check that a ninth guest is refused and
verify the result on all eight screens.

### Live Catan browser demo

After the local database setup above, install Playwright's Chromium once and
start the demo:

```bash
npx playwright install chromium
npm run test:catan:demo
```

Playwright opens three visible browser views with independent players (Anna, Ben
and Clara) in a fresh lobby on the local server. To show only one player view
while the other two players keep playing through the real UI headlessly, run:

```bash
npm run test:catan:demo:1
```

`npm run test:catan:demo:3` explicitly selects all three visible views, matching
the default command. You can also set `CATAN_DEMO_VISIBLE_BROWSERS=1`, `2` or `3`
with `npm run test:catan:demo`. The selected `CATAN_DEMO_VIEWER` is always visible;
only that player's audio is enabled, including in the one-view demo.
`CATAN_DEMO_HEADLESS=1` still makes all players headless regardless of this count.

The demo starts the match through the real UI, so terrain, numbers, harbors,
starting player, dice and cards use the
normal random generator. No prepared board, fixed seed, injected resources or
scripted dice are used. The bots vote for the map, complete snake-order setup
and play legal moves until someone reaches **8 points**. They use bank trades
and development cards; player-to-player offers are not part of the demo.

Anna's reference view stays in the foreground with a small step label; Ben and
Clara take their turns in their own sessions. Real sound effects are enabled for
Anna, other players are muted, and each action waits for
the dice animation and all scheduled audio to finish before the next action.
There is also a 1.5-second reading pause and a slower browser action speed.
The final view stays open for 15 seconds. The demo starts a development server
automatically if port 3000 is free, or reuses the running local server.

For just one complete round after setup (three player turns), or longer pauses:

```bash
CATAN_DEMO_ROUNDS=1 npm run test:catan:demo
CATAN_DEMO_STEP_MS=4000 CATAN_DEMO_TARGET=10 npm run test:catan:demo
```

Other options: `CATAN_DEMO_VIEWER=Ben` (or `Clara`) selects another fixed player
perspective. `CATAN_DEMO_SLOW_MO_MS` changes browser action speed (default
250), `CATAN_DEMO_HOLD_MS` changes the final viewing time, and
`CATAN_DEMO_MAX_TURNS` bounds a full match (default 300; hitting it fails the
test). `CATAN_DEMO_URL` selects an already-running development instance; the
demo creates a real lobby there. Use a development instance for demos.

For quick automated verification, explicitly opt into headless execution and
skip the intentional audio wait:

```bash
CATAN_DEMO_HEADLESS=1 CATAN_DEMO_STEP_MS=0 CATAN_DEMO_SLOW_MO_MS=0 CATAN_DEMO_HOLD_MS=0 CATAN_DEMO_WAIT_FOR_AUDIO=0 npm run test:catan:demo
```

The normal demo checks successful moves, unchanged terrain after map acceptance,
the victory condition, decoded/played audio, and uninterrupted sounds. Screenshots,
the generated map and playback counters are saved under
`.wrangler/playwright-results/`; failed runs include a Playwright trace. It uses
isolated browser sessions and leaves your saved local games intact. This manual
demo is separate from `npm test`.

### Catan UI preview

Build once, then start the local component preview:

```bash
npm run build
node tests/catan-ux-preview.mjs
```

Open [localhost:3002](http://localhost:3002). Prepared states cover setup,
trading, discards, card play, long histories and game over. For confirmed own
and remote construction animations, use:

```bash
CATAN_QA_FIXTURE=catan-construction.tsx node tests/catan-ux-preview.mjs
```

`CATAN_QA_PORT` overrides the preview port. Run one component preview at a time
and reload after component changes. The preview is a development tool and is
not an application route or part of the deployed UI.

### Repository map

| Path | Contents |
| --- | --- |
| [app/](app/) | Game pages, layouts, styles and API routes |
| [components/](components/) | Shared UI and game boards |
| [lib/](lib/) | Rules engines, sessions, audio and realtime helpers |
| [db/](db/) and [drizzle/](drizzle/) | D1 schema, runtime bootstrap and migrations |
| [worker/](worker/) | Worker entry point and live Durable Objects |
| [public/](public/) | PWA assets, active artwork and audio |
| [assets/](assets/) | Asset documentation and archived source material |
| [tests/](tests/) | Automated tests and browser preview fixtures |
| [scripts/setup-ubuntu.sh](scripts/setup-ubuntu.sh) | Ubuntu installer and updater |

The [Vite configuration](vite.config.ts) defines the local Worker bindings.
Catan push updates require the `CATAN_LIVE` Durable Object binding, exported
`CatanLobbyLive` class and `catan-live-v1` SQLite namespace migration. Keep those
entries in the generated Worker configuration. The Sites build also includes
hosting metadata and Drizzle migrations in `dist/.openai/`.

Core Ball uses the separate `CORE_BALL_LIVE` binding, `CoreBallLobbyLive` class
and `core-ball-live-v1` SQLite namespace migration. Its D1 table is initialized
at runtime; [0011_core_ball.sql](drizzle/0011_core_ball.sql) also provides an
idempotent migration for managed deployments.

## Ubuntu hosting with HTTPS

The installer targets Ubuntu 22.04, 24.04 and 26.04 with systemd. Install Git,
point the domain at the server and allow inbound TCP ports 80 and 443.
For a first installation use a checkout without spaces in its path.

```bash
sudo install -d -o "$USER" -g "$(id -gn)" /opt/gameson
git clone https://github.com/MrRedsnow/gameson.git /opt/gameson
cd /opt/gameson
sudo ./scripts/setup-ubuntu.sh games.example.com admin@example.com
```

### One-command updates

```bash
cd /opt/gameson && sudo ./scripts/setup-ubuntu.sh games.example.com admin@example.com
```

The installer fetches the configured branch, only fast-forwards and reruns
itself when the script changes. It refuses to overwrite tracked edits.
The previous command with an explicit `git pull --ff-only origin main` before
the script continues to work. Use `--help` for alternative ports, data paths,
Git settings and rebuild options.

- Setup updates its Ubuntu packages and the installed Node.js package. A new
  installation uses the NodeSource 22.x repository. Apply other system updates
  and schedule any required reboots separately.
- A dedicated `gameson-build` account builds tracked files in
  `/var/cache/gameson-build` while the old service remains available. The
  installer reuses dependencies when Node and the locked versions match.
  A disposable local instance checks the built pages, assets, D1 and room
  bindings before the switch.
- The [production runtime](scripts/production.mjs) uses the pinned
  [workerd binary](https://github.com/cloudflare/workerd) directly, bound to
  `127.0.0.1:3000` behind Nginx. Its native local D1 binding still requires
  `--experimental`. Keep the storage migration tests with every binary update.
  The service has no development server, watcher or inspector. Only the data
  directory and private temporary space need to be writable by the service.
- The installer saves [verified, encrypted backups](docs/maintenance.md)
  before migrating existing installations. The initial switch briefly stops
  the service, checkpoints SQLite and moves the database within
  `/var/lib/gameson/v3`. Durable Object namespaces stay in place. A missing
  or ambiguous database on an existing installation stops the upgrade.
- Root owns releases in `/opt/gameson-runtime`. The update checks the account
  and lobby APIs, then tests local HTTPS with the real hostname and certificate.
  If that switch fails, setup attempts to restore the previous running service.
  The previous release is retained until the next successful deployment.
- The [reverse proxy](scripts/render-nginx.sh) disables per-site access logs,
  strips untrusted forwarding information, sets a fresh script nonce per
  request and redirects HTTP to HTTPS. Certbot handles renewal. Existing
  server logs are left intact. Review access and retention for old logs
  separately. For login credentials, see [social login](docs/social-login.md).

### Monitoring and recovery

The daily `gameson-security.timer` runs a full npm audit against the installed
lockfile and checks Ubuntu security updates, Node.js updates and reboot status.
It uses the package indexes maintained by Ubuntu's `apt-daily.timer`. The audit
shares dependency metadata with the npm registry. A finding or failed check
marks the check unit failed and writes the report to the local journal.
Setup also runs it during each update. The job does not send email or modify
the release. Investigate the report and update tested dependencies in Git.

```bash
systemctl status gameson
systemctl list-timers gameson-maintenance.timer gameson-security.timer
sudo journalctl -u gameson-security.service -n 50 --no-pager
sudo journalctl -u gameson-maintenance.service -n 30 --no-pager
sudo certbot renew --dry-run
```

The daily maintenance timer backs up the databases online, verifies the
archive, expires old records and rotates local archives after 14 days.
**Keep a separate offline copy of `/etc/gameson-backup/identity.age` and an
off-host copy of the encrypted archives** to recover from a lost server.
The [maintenance guide](docs/maintenance.md) covers retention, recovery
and restore checks.
