import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-page-live-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  entryPoints: [resolve(root, "app/catan/page.tsx")], outfile: output,
  absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", jsx: "automatic", logLevel: "silent",
  plugins: [{
    name: "page-browser-boundaries",
    setup(builder) {
      builder.onLoad({ filter: /[/\\]catan-live-client\.ts$/ }, () => ({
        contents: "export const startCatanLive = (session, callbacks) => globalThis.catanPageLiveTest.connect(session, callbacks);",
        loader: "js",
      }));
      // Keep the real dialog buttons and page event handlers; replace only the
      // portal/focus implementation that needs a complete browser DOM.
      builder.onLoad({ filter: /[/\\]ui[/\\]dialog\.tsx$/ }, () => ({
        contents: 'import { createElement, Fragment } from "react"; export const Dialog = ({ children }) => createElement(Fragment, null, children); export const DialogContent = ({ children, className }) => createElement("div", { className }, children); export const DialogTitle = ({ children }) => createElement("h2", null, children); export const DialogDescription = ({ children }) => createElement("p", null, children);',
        loader: "js",
      }));
    },
  }],
});
after(() => rm(output, { force: true }));
const { default: CatanPage } = createRequire(import.meta.url)(output);

/** Minimal React DOM host: real React state, effects and delegated clicks. */
class HostNode {
  constructor(ownerDocument, nodeType, nodeName, namespaceURI = "http://www.w3.org/1999/xhtml") {
    Object.assign(this, { ownerDocument, nodeType, nodeName, tagName: nodeName, namespaceURI, parentNode: null, childNodes: [], nodeValue: "", style: {}, value: "", checked: false, attributes: new Map(), listeners: new Map() });
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get options() { return this.childNodes.filter((node) => node.nodeName === "OPTION"); }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map((child) => child.textContent).join(""); }
  set textContent(value) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (this.nodeType === 3) this.nodeValue = String(value);
    else if (value !== "") this.appendChild(this.ownerDocument.createTextNode(String(value)));
  }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, before) {
    child.parentNode?.removeChild(child);
    const index = before === null ? this.childNodes.length : this.childNodes.indexOf(before);
    assert.ok(index >= 0); this.childNodes.splice(index, 0, child); child.parentNode = this; return child;
  }
  removeChild(child) { const index = this.childNodes.indexOf(child); assert.ok(index >= 0); this.childNodes.splice(index, 1); child.parentNode = null; return child; }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (this.nodeName === "OPTION" && name === "value") this.value = String(value);
  }
  setAttributeNS(namespace, name, value) { this.setAttribute(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  contains(node) { return node === this || this.childNodes.some((child) => child.contains(node)); }
  addEventListener(type, callback) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(callback); }
  removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); }
  dispatchEvent(event) {
    event.target = this;
    const ancestors = [];
    if (event.bubbles) for (let node = this.parentNode; node; node = node.parentNode) ancestors.push(node);
    for (const node of [this, ...ancestors]) {
      event.currentTarget = node;
      for (const callback of node.listeners.get(event.type) ?? []) callback(event);
      if (event.cancelBubble) break;
    }
    return !event.defaultPrevented;
  }
}

const SESSION_KEY = "gameson-catan-session-v1";
const session = { lobbyId: "ABCDEF", token: "private-session-token" };
const waitingLobby = {
  lobby: { id: session.lobbyId, name: "Inselrunde", hostPlayerId: "host", targetPoints: 12, discoverable: true, revision: 2 },
  members: [{ id: "host", name: "Anna" }, { id: "guest", name: "Ben" }], me: { id: "guest", name: "Ben" }, game: null,
};
const waitingOverview = { lobby: waitingLobby.lobby, members: waitingLobby.members, rounds: [], joinable: true };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

async function harness(t, { revokeOnRefresh = false, storedPrompt = false, listing = { lobbies: [], rounds: [] }, overview = waitingOverview, profile = null, entries = [], seats = [], account = {}, avatars = {} } = {}) {
  const photoRequests = [];
  let nextId = 0; let clock = 0;
  const frames = new Map(); const intervals = new Map(); const stored = new Map([[SESSION_KEY, JSON.stringify(session)]]);
  const timeouts = new Map();
  const posts = []; const gets = []; const liveConnections = []; const history = [];
  const document = new HostNode(null, 9, "#document"); document.ownerDocument = document;
  document.hidden = false;
  document.createElement = (name) => new HostNode(document, 1, name.toUpperCase());
  document.createElementNS = (namespace, name) => new HostNode(document, 1, name, namespace);
  document.createTextNode = (text) => { const node = new HostNode(document, 3, "#text"); node.nodeValue = text; return node; };
  document.documentElement = document.createElement("html"); document.body = document.createElement("body"); document.activeElement = document.body;
  document.appendChild(document.documentElement); document.documentElement.appendChild(document.body);
  const location = {
    origin: "https://gameson.test", pathname: "/catan", search: storedPrompt ? "" : `?lobby=${session.lobbyId}`,
    get href() { return this.origin + this.pathname + this.search; },
  };
  const updateLocation = (url) => { location.search = new URL(url, location.origin).search; };
  const window = Object.assign(new EventTarget(), {
    document, HTMLElement: HostNode, HTMLIFrameElement: class {},
    location,
    history: {
      state: null,
      replaceState(state, _title, url) { this.state = state; history.push(url); updateLocation(url); },
      pushState(state, title, url) { this.replaceState(state, title, url); },
    },
    setTimeout(callback, delay) { const id = ++nextId; timeouts.set(id, { callback, at: clock + delay }); return id; },
    clearTimeout(id) { timeouts.delete(id); },
  });
  document.defaultView = window;
  const boundary = {
    connect(current, callbacks) {
      const connection = { session: current, callbacks, refreshes: 0, disposals: 0 };
      liveConnections.push(connection);
      return {
        async refresh() {
          connection.refreshes++;
          if (revokeOnRefresh) {
            callbacks.onConnection(false);
            callbacks.onRevoked(401, "Bitte tritt der Lobby erneut bei.");
          }
        },
        dispose() { connection.disposals++; },
      };
    },
  };
  const globals = {
    document, window, navigator: {}, IS_REACT_ACT_ENVIRONMENT: true, catanPageLiveTest: boundary,
    localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) },
    requestAnimationFrame(callback) { const id = ++nextId; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setInterval(callback) { const id = ++nextId; intervals.set(id, callback); return id; },
    clearInterval(id) { intervals.delete(id); },
    fetch(url, options = {}) {
      if (options.method === "POST") return new Promise((resolve, reject) => { posts.push({ url, options, body: JSON.parse(options.body), resolve, reject }); });
      gets.push(url);
      if (url.startsWith("/api/catan?avatars=1&")) {
        photoRequests.push({ url, headers: options.headers });
        const headers = new Headers({ ETag: '"photos"' });
        return Promise.resolve({ ok: true, status: 200, headers, json: async () => ({ avatars: { ...avatars } }) });
      }
      if (url === "/api/account") {
        return Promise.resolve({ ok: true, json: async () => ({ profile, guestWins: 0, providers: ["steam"], ...account }) });
      }
      if (url === "/api/catan/leaderboard?offset=0") {
        return Promise.resolve({ ok: true, json: async () => ({ entries, hasMore: false, myId: profile?.id ?? null }) });
      }
      if (url === "/api/catan?mine=1") {
        assert.ok(profile);
        return Promise.resolve({ ok: true, json: async () => ({ seats }) });
      }
      if (storedPrompt && url === `/api/catan?lobby=${session.lobbyId}&peek=1`) {
        assert.equal(options.headers.Authorization, `Bearer ${session.token}`);
        return Promise.resolve({ ok: true, status: 200, json: async () => waitingLobby });
      }
      if (url === `/api/catan?overview=1&lobby=${session.lobbyId}`) {
        if (!overview) return Promise.reject(new Error("Overview offline"));
        return Promise.resolve({ ok: true, status: 200, json: async () => overview });
      }
      assert.equal(url, "/api/catan?nearby=1", "Session recovery uses the mounted live controller.");
      if (!listing) return Promise.reject(new Error("Discovery offline"));
      return Promise.resolve({ ok: true, status: 200, json: async () => listing });
    },
  };
  const original = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  const container = document.createElement("div"); document.body.appendChild(container);
  const reactRoot = createRoot(container);
  t.after(async () => {
    await act(() => reactRoot.unmount());
    for (const [key, descriptor] of Object.entries(original)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  function find(predicate, node = container) { if (predicate(node)) return node; for (const child of node.childNodes) { const found = find(predicate, child); if (found) return found; } return null; }
  function inDialog(node) { for (let parent = node.parentNode; parent; parent = parent.parentNode) if (parent.getAttribute("class")?.includes("game-confirm-dialog")) return true; return false; }
  async function click(predicate) {
    const button = find((node) => node.tagName === "BUTTON" && predicate(node));
    assert.ok(button, "The requested page action is visible.");
    await act(async () => {
      button.dispatchEvent({ type: "click", bubbles: true, button: 0, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.cancelBubble = true; } });
      await flush();
    });
  }
  await act(async () => { reactRoot.render(createElement(CatanPage)); await flush(); });
  await act(async () => { const queued = [...frames.values()]; frames.clear(); queued.forEach((callback) => callback()); await flush(); });
  if (storedPrompt) {
    assert.equal(liveConnections.length, 0, "The stored session waits for the player's choice.");
    assert.match(container.textContent, /Zurück zu „Inselrunde“\?/);
  } else {
    assert.equal(liveConnections.length, 1, "The real startup effect resumes the stored session.");
    await act(() => liveConnections[0].callbacks.onState(waitingLobby, { baseline: true }));
    assert.match(container.textContent, /Eure Catan-Lobby/);
  }
  return {
    container, posts, gets, photoRequests, liveConnections, history, stored, find, click,
    async refreshListing(next) {
      listing = next;
      await act(async () => { document.dispatchEvent({ type: "visibilitychange" }); await flush(); });
    },
    async refreshOverview(next) {
      overview = next;
      await this.advance(10000);
    },
    async traverse(url) {
      const state = window.history.state;
      assert.ok(state?.catanRound, "Round navigation records Catan entries in the browser history.");
      updateLocation(url);
      await act(async () => { window.dispatchEvent(Object.assign(new Event("popstate"), { state })); await flush(); });
      await act(async () => { const queued = [...frames.values()]; frames.clear(); queued.forEach((callback) => callback()); await flush(); });
    },
    async advance(milliseconds) {
      const until = clock + milliseconds;
      while (true) {
        const next = [...timeouts.entries()].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        const [id, timer] = next; clock = timer.at; timeouts.delete(id);
        await act(async () => { timer.callback(); await flush(); });
      }
      clock = until;
    },
    async leave() {
      await click((button) => button.textContent === "Lobby verlassen" && !inDialog(button));
      await click((button) => button.textContent === "Lobby verlassen" && inDialog(button));
      assert.equal(posts.length, 1);
      assert.equal(posts[0].body.action, "leave"); assert.equal(posts[0].body.lobbyId, session.lobbyId);
      assert.equal(posts[0].options.headers.Authorization, `Bearer ${session.token}`);
    },
    async revoke(status = 401) {
      await act(async () => {
        liveConnections[0].callbacks.onConnection(false);
        liveConnections[0].callbacks.onRevoked(status, "Bitte tritt der Lobby erneut bei.");
        await flush();
      });
    },
    async resolvePost() { await act(async () => { posts[0].resolve({ ok: true, status: 200, json: async () => ({ left: true }) }); await flush(); }); },
    async resolvePostThenQueuedRevocation() {
      await act(async () => {
        posts[0].resolve({ ok: true, status: 200, json: async () => ({ left: true }) });
        await flush();
        assert.equal(stored.has(SESSION_KEY), false, "The POST continuation has already completed the leave.");
        assert.equal(history.at(-1), "/catan");
        assert.equal(liveConnections[0].disposals, 0, "The old connection remains mounted until React commits the queued update.");
        liveConnections[0].callbacks.onConnection(false);
        liveConnections[0].callbacks.onRevoked(401, "Bitte tritt der Lobby erneut bei.");
        await flush();
      });
    },
    async rejectPost() { await act(async () => { posts[0].reject(new Error("Response lost")); await flush(); }); },
    assertHome() {
      assert.ok(find((node) => node.getAttribute("aria-label") === "Spielmodus auswählen"));
      assert.equal(find((node) => node.getAttribute("role") === "alert"), null);
      assert.doesNotMatch(container.textContent, /Eure Catan-Lobby|Bitte tritt|Bestätigung fehlt|Lobby beitreten.*Lobbycode/s);
      assert.equal(stored.has(SESSION_KEY), false);
      assert.equal(history.at(-1), "/catan");
      assert.equal(liveConnections[0].disposals, 1);
    },
  };
}

test("Catan photos follow seat IDs, update after withdrawal and never enter saved lobby data", async t => {
  const avatars = { host: "data:image/jpeg;base64,abc" };
  const env = await harness(t, { avatars });
  const picture = () => env.find(node => node.getAttribute("class") === "catan-player-photo");
  assert.equal(env.photoRequests.length, 1);
  assert.equal(env.photoRequests[0].headers.get("Authorization"), `Bearer ${session.token}`);
  assert.ok(picture().parentNode.parentNode.textContent.includes("Anna"));
  assert.ok(env.container.textContent.includes("BBen"));
  assert.ok(![...env.stored.values()].some(value => value.includes(avatars.host)));
  const renamed = { ...waitingLobby, lobby: { ...waitingLobby.lobby, revision: 3 }, members: [{ id: "host", name: "Rosa" }, waitingLobby.members[1]] };
  await act(() => env.liveConnections[0].callbacks.onState(renamed, { baseline: false }));
  assert.ok(picture().parentNode.parentNode.textContent.includes("Rosa"));
  assert.equal(env.photoRequests.length, 1);
  delete avatars.host;
  await env.advance(60_000);
  assert.equal(env.photoRequests[1].headers.get("If-None-Match"), '"photos"');
  assert.equal(picture(), null);
  assert.match(env.container.textContent, /RRosa/);
});

test("The public Catan overview requests only visible lobby photos without seat credentials", async t => {
  const env = await harness(t, { storedPrompt: true, avatars: { guest: "data:image/jpeg;base64,abc" } });
  await env.click(button => button.textContent === "Zurück zur Runde");
  await env.traverse(`/catan?lobby=${session.lobbyId}&overview=1`);
  assert.equal(env.photoRequests.length, 1);
  assert.equal(env.photoRequests[0].url, "/api/catan?avatars=1&lobby=ABCDEF&overview=1");
  assert.equal(env.photoRequests[0].headers.has("Authorization"), false);
  assert.ok(env.find(node => node.getAttribute("class") === "catan-player-photo").parentNode.parentNode.textContent.includes("Ben"));
  await env.refreshOverview({ ...waitingOverview, members: [] });
  assert.equal(env.find(node => node.getAttribute("class") === "catan-player-photo"), null);
});

test("Guests can read the leaderboard and go directly to Gameson sign-in", async (t) => {
  const env = await harness(t, { entries: [{ id: "winner", name: "Lina", avatar: null, rank: 1, wins: 3 }] });
  await env.leave(); await env.resolvePost();
  await env.click(button => button.textContent === "Globale Rangliste");
  assert.match(env.container.textContent, /Melde dich an, um an der Rangliste teilzunehmen/);
  assert.match(env.container.textContent, /Gastsiege aus diesem Browser/);
  assert.match(env.container.textContent, /Lina.*3/);
  await env.click(button => button.textContent === "Jetzt anmelden");
  assert.equal(env.find(node => node.getAttribute("aria-label") === "Rangliste schließen"), null);
  assert.match(env.container.textContent, /Mit Steam anmelden/);
  assert.match(env.container.textContent, /Ohne Konto fortfahren/);
});

test("The empty leaderboard invites guests to sign in", async (t) => {
  const env = await harness(t);
  await env.leave(); await env.resolvePost();
  await env.click(button => button.textContent === "Globale Rangliste");
  assert.match(env.container.textContent, /Jetzt anmelden/);
  assert.match(env.container.textContent, /die ersten Catan-Siege/);
});

test("A signed-in player without wins sees no leaderboard sign-in prompt", async (t) => {
  const env = await harness(t, { profile: { id: "new", name: "Pia", avatar: null } });
  await env.leave(); await env.resolvePost();
  await env.click(button => button.textContent === "Globale Rangliste");
  assert.match(env.container.textContent, /die ersten Catan-Siege/);
  assert.match(env.container.textContent, /Im Profil kannst du die Anzeige/);
  assert.doesNotMatch(env.container.textContent, /Melde dich an|Jetzt anmelden/);
});

test("Profile and avatar publication are opt-in and account deletion needs confirmation", async (t) => {
  const profile = { id: "my-id", name: "Rosa", avatar: "data:image/jpeg;base64,abc" };
  const account = { visibility: { leaderboard: false, avatar: false }, recentLogin: true, wins: 3 };
  const env = await harness(t, { profile, account });
  await env.click(button => button.getAttribute("aria-label") === "Profil von Rosa bearbeiten");
  assert.match(env.container.textContent, /3 Catan-Siege/);
  const showProfile = env.find(node => node.getAttribute("aria-describedby") === "gameson-ranking-hint");
  const showAvatar = env.find(node => node.tagName === "INPUT" && node.parentNode.tagName === "LABEL" && node.parentNode.textContent.includes("Dieses Foto"));
  assert.equal(showProfile.checked, false);
  assert.equal(showAvatar.checked, false);
  assert.ok(showAvatar.attributes.has("disabled"));
  const catanPhoto = env.find(node => node.getAttribute("aria-describedby") === "gameson-catan-photo-hint");
  assert.equal(catanPhoto.checked, false);
  assert.ok(!catanPhoto.attributes.has("disabled"));
  assert.match(catanPhoto.parentNode.textContent, /Profilfoto in Catan-Lobbys und Partien zeigen/);
  assert.match(env.container.textContent, /Mitspielenden.*Zuschauer.*Lobbyübersicht/);
  assert.match(env.container.textContent, /Daten herunterladen/);
  await env.click(button => button.textContent.trim() === "Konto löschen");
  assert.match(env.container.textContent, /LÖSCHEN/);
  assert.ok(env.find(node => node.tagName === "BUTTON" && node.textContent.trim() === "Endgültig löschen").attributes.has("disabled"));
  await env.click(button => button.textContent === "Abbrechen");
  assert.equal(env.posts.length, 0);
});

async function submitProfile(env) {
  const form = env.find(node => node.getAttribute("id") === "gameson-profile-name").parentNode;
  await act(async () => {
    form.dispatchEvent({ type: "submit", bubbles: true, preventDefault() { this.defaultPrevented = true; } });
    await flush();
  });
  assert.equal(env.posts.length, 1);
  assert.equal(env.posts[0].url, "/api/account");
  return env.posts[0].body;
}

const accountPhoto = "data:image/jpeg;base64,abc";
for (const [label, visibility, shareCatanPhoto, toggle, expected] of [
  ["share only in Catan", { leaderboard: false, avatar: false }, false, "Profilfoto in Catan", { shareCatanPhoto: true, avatar: accountPhoto }],
  ["keep a leaderboard photo private in Catan", { leaderboard: true, avatar: true }, false, null, {}],
  ["stop sharing in Catan", { leaderboard: true, avatar: true }, true, "Profilfoto in Catan", { shareCatanPhoto: false }],
  ["disable the leaderboard", { leaderboard: true, avatar: true }, true, "Profil und Siege", { visibility: { leaderboard: false, avatar: false } }],
  ["publish the leaderboard photo", { leaderboard: true, avatar: false }, true, "Dieses Foto", { visibility: { avatar: true }, avatar: accountPhoto }],
  ["save without overwriting permissions changed elsewhere", { leaderboard: true, avatar: true }, true, null, {}],
]) {
  test(`Profile photo permissions can change independently: ${label}`, async (t) => {
    const profile = { id: "my-id", name: "Rosa", avatar: accountPhoto };
    const env = await harness(t, { profile, account: { visibility, shareCatanPhoto } });
    await env.click(button => button.getAttribute("aria-label") === "Profil von Rosa bearbeiten");
    const catan = env.find(node => node.getAttribute("aria-describedby") === "gameson-catan-photo-hint");
    assert.equal(catan.checked, shareCatanPhoto);
    if (toggle) {
      const input = env.find(node => node.tagName === "INPUT" && node.parentNode.tagName === "LABEL" && node.parentNode.textContent.includes(toggle));
      await act(async () => {
        // The minimal host does not mirror input attributes or perform the browser's default toggle.
        input.type = "checkbox";
        input.checked = !input.checked;
        input.dispatchEvent({ type: "click", bubbles: true, button: 0 });
      });
    }
    assert.deepEqual(await submitProfile(env), { action: "profile", accountId: profile.id, name: profile.name, ...expected });
  });
}

test("Replacing the profile photo requires two fresh sharing choices", async (t) => {
  const profile = { id: "my-id", name: "Rosa", avatar: "data:image/jpeg;base64,abc" };
  const env = await harness(t, { profile, account: { visibility: { leaderboard: true, avatar: true }, shareCatanPhoto: true } });
  await env.click(button => button.getAttribute("aria-label") === "Profil von Rosa bearbeiten");
  const fileInput = env.find(node => node.getAttribute("aria-label") === "Profilfoto auswählen");
  const replacement = "data:image/jpeg;base64,xyz";
  const create = document.createElement;
  t.mock.method(document, "createElement", tag => tag === "canvas" ? {
    getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL: () => replacement,
  } : create(tag));
  const previous = globalThis.Image;
  globalThis.Image = class { naturalWidth = 160; naturalHeight = 160; async decode() {} };
  t.after(() => { if (previous) globalThis.Image = previous; else delete globalThis.Image; });
  await act(async () => {
    fileInput.type = "file";
    fileInput.files = [new Blob(["photo"], { type: "image/jpeg" })];
    fileInput.dispatchEvent({ type: "change", bubbles: true });
    await flush();
  });
  assert.equal(env.find(node => node.getAttribute("aria-describedby") === "gameson-catan-photo-hint").checked, false);
  assert.equal(env.find(node => node.tagName === "INPUT" && node.parentNode.textContent.includes("Dieses Foto")).checked, false);
  assert.equal(env.find(node => node.getAttribute("aria-describedby") === "gameson-ranking-hint").checked, true);
  assert.deepEqual(await submitProfile(env), {
    action: "profile", accountId: profile.id, name: profile.name,
    avatar: replacement, visibility: { avatar: false }, shareCatanPhoto: false,
  });
});

test("Removing the profile photo clears both photo permissions", async (t) => {
  const profile = { id: "my-id", name: "Rosa", avatar: "data:image/jpeg;base64,abc" };
  const env = await harness(t, { profile, account: { visibility: { leaderboard: true, avatar: true }, shareCatanPhoto: true } });
  await env.click(button => button.getAttribute("aria-label") === "Profil von Rosa bearbeiten");
  await env.click(button => button.textContent === "Foto entfernen");
  assert.equal(env.find(node => node.getAttribute("aria-describedby") === "gameson-catan-photo-hint"), null);
  assert.deepEqual(await submitProfile(env), {
    action: "profile", accountId: profile.id, name: profile.name,
    avatar: null, visibility: { avatar: false }, shareCatanPhoto: false,
  });
});

test("Provider photos are never downloaded until requested, and older sessions must reauthenticate for deletion", async (t) => {
  const env = await harness(t, { profile: { id: "new", name: "Rosa", avatar: null }, account: { initialPhoto: true, recentLogin: false } });
  await env.click(button => button.getAttribute("aria-label") === "Profil von Rosa bearbeiten");
  assert.equal(env.gets.includes("/api/account/photo"), false);
  assert.equal(env.posts.length, 0);
  await env.click(button => button.textContent === "Anbieterfoto übernehmen");
  assert.equal(env.posts[0].url, "/api/account/photo");
  await act(async () => { env.posts[0].resolve({ ok: false }); await flush(); });
  await env.click(button => button.textContent.trim() === "Konto löschen");
  assert.match(env.container.textContent, /Mit Steam anmelden/);
  assert.doesNotMatch(env.container.textContent, /Endgültig löschen/);
});

test("Catan offers sign-in in the lobby and mode selection without forcing a welcome prompt", async (t) => {
  const env = await harness(t);
  for (const target of [`/catan?lobby=${session.lobbyId}`, "/catan"]) {
    const header = env.find(node => node.tagName === "HEADER");
    assert.match(header.textContent, /Anmelden/);
    assert.doesNotMatch(env.container.textContent, /Wie möchtest du spielen|Mit Steam anmelden/);
    await env.click(button => header.contains(button) && button.textContent.trim() === "Anmelden");
    const link = env.find(node => node.tagName === "A" && node.textContent.includes("Mit Steam anmelden"));
    const auth = new URL(link.getAttribute("href"), "https://gameson.test");
    assert.equal(auth.searchParams.get("returnTo"), target);
    assert.equal(auth.searchParams.get("provider"), "steam");
    await env.click(button => button.getAttribute("aria-label") === "Schließen");
    if (env.stored.has(SESSION_KEY)) { await env.leave(); await env.resolvePost(); env.assertHome(); }
  }
});

test("Catan opens account settings from the avatar and logs out without leaving the seat", async (t) => {
  const profile = { id: "my-id", name: "Pia", avatar: null };
  const env = await harness(t, { profile });
  const header = env.find(node => node.tagName === "HEADER");
  await env.click(button => header.contains(button) && button.getAttribute("aria-label") === "Profil von Pia bearbeiten");
  assert.equal(env.find(node => node.getAttribute("id") === "gameson-profile-name").value, profile.name);
  assert.match(env.container.textContent, /Foto hochladen/);
  await env.click(button => button.getAttribute("aria-label") === "Schließen");
  await env.click(button => header.contains(button) && button.textContent.trim() === "Abmelden");
  const [logout] = env.posts;
  assert.equal(logout.url, "/api/account");
  assert.deepEqual(logout.body, { action: "logout", accountId: profile.id });
  await act(async () => {
    logout.resolve({ ok: true, json: async () => ({ profile: null, guestWins: 0, providers: ["steam"] }) });
    await flush();
  });
  assert.match(header.textContent, /Anmelden/);
  assert.match(env.container.textContent, /Ben \(du\)/);
  assert.equal(env.stored.get(SESSION_KEY), JSON.stringify(session));
  assert.equal(env.liveConnections[0].disposals, 0);
  assert.equal(env.gets.filter(url => url === "/api/account").length, 1);
});

test("stored round waits four seconds and is only discarded after the extra click", async (t) => {
  const env = await harness(t, { storedPrompt: true });
  const leaveButton = () => env.find((node) => node.tagName === "BUTTON" && node.textContent === "Lobby verlassen");
  await env.click((button) => button.textContent === "Laufende Runde verlassen");
  assert.match(env.container.textContent, /Noch 4 Sekunden/);
  assert.equal(leaveButton(), null);
  await env.advance(3000);
  assert.match(env.container.textContent, /Noch 1 Sekunde/);
  await env.advance(999);
  assert.equal(leaveButton(), null);
  assert.equal(env.stored.has(SESSION_KEY), true);
  await env.advance(1);
  assert.ok(leaveButton());
  assert.match(env.container.textContent, /Du kannst das Verlassen jetzt bestätigen/);
  assert.equal(env.stored.has(SESSION_KEY), true, "The countdown must preserve the stored session.");
  await env.advance(10000);
  assert.ok(leaveButton());
  assert.equal(env.stored.has(SESSION_KEY), true, "Waiting longer must never leave automatically.");
  await env.click((button) => button.textContent === "Lobby verlassen");
  assert.equal(env.stored.has(SESSION_KEY), false);
  assert.doesNotMatch(env.container.textContent, /Laufende Runde gefunden|Verlassen bestätigen/);
  assert.equal(env.posts.length, 0); assert.equal(env.liveConnections.length, 0);
});

test("stored round can be kept during and after the countdown, then rejoined", async (t) => {
  const env = await harness(t, { storedPrompt: true });
  await env.click((button) => button.textContent === "Laufende Runde verlassen");
  await env.advance(2000);
  await env.click((button) => button.textContent === "Abbrechen – in der Runde bleiben");
  await env.advance(5000);
  assert.match(env.container.textContent, /Zurück zu „Inselrunde“\?/);
  assert.equal(env.stored.has(SESSION_KEY), true);
  await env.click((button) => button.textContent === "Laufende Runde verlassen");
  assert.match(env.container.textContent, /Noch 4 Sekunden/);
  await env.advance(4000);
  await env.click((button) => button.textContent === "Abbrechen – in der Runde bleiben");
  assert.match(env.container.textContent, /Zurück zu „Inselrunde“\?/);
  await env.click((button) => button.textContent === "Zurück zur Runde");
  assert.equal(env.liveConnections.length, 1);
  assert.deepEqual(env.liveConnections[0].session, session);
  assert.equal(env.stored.has(SESSION_KEY), true);
  assert.equal(env.posts.length, 0);
});

test("Catan browser Back opens the mode selection and keeps the online round resumable", async (t) => {
  const env = await harness(t, { storedPrompt: true });
  await env.click((button) => button.textContent === "Zurück zur Runde");
  const [menu, round] = env.history;
  assert.deepEqual([menu, round], ["/catan?menu=1", `/catan?lobby=${session.lobbyId}`]);

  await env.traverse(menu);
  assert.match(env.container.textContent, /Lobby erstellen.*Lobby beitreten/);
  assert.doesNotMatch(env.container.textContent, /Laufende Runde verlassen/);
  assert.equal(env.liveConnections[0].disposals, 1);
  assert.equal(env.stored.has(SESSION_KEY), true);

  await env.traverse(round);
  assert.deepEqual(env.liveConnections[1].session, session);
  await env.traverse(menu);
  await env.click((button) => button.textContent === "Online-Partie fortsetzen");
  assert.deepEqual(env.liveConnections[2].session, session);
  assert.equal(env.posts.length, 0);
});

test("voluntary WebSocket revocation before HTTP success keeps the home screen free of errors", async (t) => {
  const env = await harness(t); await env.leave(); await env.revoke(); env.assertHome();
  await env.resolvePost(); env.assertHome();
  assert.equal(env.liveConnections[0].refreshes, 0);
});

test("voluntary WebSocket revocation before a lost HTTP response avoids recovery and error notices", async (t) => {
  const env = await harness(t); await env.leave(); await env.revoke(404); env.assertHome();
  await env.rejectPost(); env.assertHome();
  assert.equal(env.liveConnections[0].refreshes, 0);
});

test("recovery revocation after a failed leave response completes the same voluntary leave", async (t) => {
  const env = await harness(t, { revokeOnRefresh: true }); await env.leave(); await env.rejectPost(); env.assertHome();
  assert.equal(env.liveConnections[0].refreshes, 1);
});

test("a queued WebSocket revocation after HTTP success remains voluntary until effect cleanup", async (t) => {
  const env = await harness(t); await env.leave(); await env.resolvePostThenQueuedRevocation(); env.assertHome();
  assert.equal(env.liveConnections[0].refreshes, 0);
});

test("unsolicited revocation still asks the player to rejoin and preserves its reason", async (t) => {
  const env = await harness(t); await env.revoke();
  const alert = env.find((node) => node.getAttribute("role") === "alert");
  assert.ok(alert); assert.match(alert.textContent, /Bitte tritt der Lobby erneut bei\./);
  assert.equal(env.find((node) => node.getAttribute("aria-label") === "Spielmodus auswählen"), null);
  assert.equal(env.find((node) => node.getAttribute("id") === "catan-join-code")?.value, session.lobbyId);
  assert.equal(env.stored.has(SESSION_KEY), false);
  assert.equal(env.posts.length, 0); assert.equal(env.liveConnections[0].refreshes, 0); assert.equal(env.liveConnections[0].disposals, 1);
});

test("a selected waiting lobby becomes a direct spectator link alongside other live rounds", async (t) => {
  const lobby = { id: session.lobbyId, name: "Inselrunde", player_count: 2, capacity: 8 };
  const other = { lobbyId: "ABC123", name: "Abendrunde", id: "other", phase: "roll", turn: 8, playerCount: 4 };
  const env = await harness(t, { listing: { lobbies: [lobby], rounds: [other] } });
  await env.revoke();
  const playerName = () => env.find((node) => node.getAttribute("id") === "catan-player-name");
  const watch = (round) => env.find((node) => node.getAttribute("href") === `/catan/spectate?lobby=${round.lobbyId}&game=${round.id}`);
  assert.match(env.container.textContent, /Ausgewählte LobbyInselrunde/);
  assert.ok(playerName());
  assert.match(watch(other).textContent, /Abendrunde.*Zug 8.*Zuschauen/);

  const started = { lobbyId: lobby.id, name: lobby.name, id: "new", phase: "map_vote", turn: 0, playerCount: 2 };
  await env.refreshListing({ lobbies: [], rounds: [other, started] });
  assert.equal(playerName(), null);
  assert.match(watch(started).textContent, /Inselrunde.*Kartenabstimmung.*Zuschauen/);
  assert.match(env.container.textContent, /Laufende RundenInselrunde.*Abendrunde/);
  assert.equal(env.container.textContent.match(/Inselrunde/g)?.length, 1);
  assert.equal(env.posts.length, 0);
  assert.equal(env.stored.has(SESSION_KEY), false);
});

test("the open spectator list removes disconnected rounds, recovers and drops stale links on errors", async (t) => {
  const round = { lobbyId: "ABC123", name: "Abendrunde", id: "other", phase: "roll", turn: 8, playerCount: 4 };
  const listing = { lobbies: [], rounds: [round] };
  const env = await harness(t, { listing });
  await env.revoke();
  const watch = () => env.find(node => node.getAttribute("href") === "/catan/spectate?lobby=ABC123&game=other");
  assert.ok(watch());
  await env.refreshListing({ lobbies: [], rounds: [] });
  assert.equal(watch(), null);
  await env.refreshListing(listing);
  assert.ok(watch());
  await env.refreshListing(null);
  assert.equal(watch(), null);
  assert.match(env.container.textContent, /Liste konnte nicht aktualisiert werden/);
});

test("code lookup polls for live play without offering a closed seat when the last player leaves or the game ends", async (t) => {
  const closed = { ...waitingOverview, joinable: false };
  const playing = { ...closed, rounds: [{ id: "game", phase: "roll", turn: 8, playerCount: 3 }] };
  const env = await harness(t, { overview: playing, profile: { id: "user", name: "Pia", avatar: null } });
  await env.revoke();
  const watch = () => env.find(node => node.getAttribute("href") === "/catan/spectate?lobby=ABCDEF&game=game");
  const playerName = () => env.find(node => node.getAttribute("id") === "catan-player-name");
  assert.ok(watch());
  await env.refreshOverview(closed);
  assert.equal(watch(), null);
  assert.equal(playerName(), null);
  assert.match(env.container.textContent, /weder mitspielen noch zuschauen/);
  const requests = env.gets.length;
  await act(async () => {
    env.find(node => node.tagName === "FORM").dispatchEvent({ type: "submit", bubbles: true, preventDefault() { this.defaultPrevented = true; } });
    await flush();
  });
  assert.equal(env.gets.length, requests);
  assert.equal(env.posts.length, 0);

  await env.refreshOverview(playing);
  assert.ok(watch());
  await env.refreshOverview(null);
  assert.equal(watch(), null);
  assert.equal(playerName(), null);
  await env.refreshOverview(playing);
  assert.ok(watch());
  await env.refreshOverview(closed);
  assert.equal(watch(), null);
  await env.refreshOverview(waitingOverview);
  assert.equal(playerName().value, "Pia");
});

test("Account seats can be resumed on another device without entering a round name", async t => {
  const seat = { lobbyId: "NEU123", name: "Winterinsel", playing: true, playerName: "Anna" };
  const env = await harness(t, { profile: { id: "p", name: "Anna" }, seats: [seat] });
  await env.leave();
  await env.resolvePost();
  await env.click(button => button.textContent.includes("Winterinsel") && button.textContent.includes("Fortsetzen"));
  const request = env.posts.at(-1);
  assert.deepEqual(request.body, { action: "resume", lobbyId: seat.lobbyId });
  const session = { lobbyId: seat.lobbyId, token: "fresh" };
  const state = { ...waitingLobby, lobby: { ...waitingLobby.lobby, id: seat.lobbyId } };
  await act(async () => { request.resolve({ ok: true, json: async () => ({ session, state }) }); await flush(); });
  assert.deepEqual(JSON.parse(env.stored.get(SESSION_KEY)), session);
  assert.deepEqual(env.liveConnections.at(-1).session, session);
  assert.equal(env.history.at(-1), "/catan?lobby=NEU123");
});

test("Revocation in an old tab preserves a newly rotated credential stored in another tab", async t => {
  const env = await harness(t);
  const replacement = { ...session, token: "fresh" };
  env.stored.set(SESSION_KEY, JSON.stringify(replacement));
  await env.revoke();
  assert.deepEqual(JSON.parse(env.stored.get(SESSION_KEY)), replacement);
});
