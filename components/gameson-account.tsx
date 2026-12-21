"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Camera, Dices, LogIn, LogOut, Pencil, Trophy, UserRound, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fetchAccount, updateAccount, type AccountState } from "@/lib/account";
import "./gameson-account.css";

const CHOICE_KEY = "gameson:entry-choice";
const providerNames = { google: "Google", apple: "Apple", steam: "Steam" };
type DialogSource = "welcome" | "button" | "login" | "error";

function rememberChoice() {
  try { localStorage.setItem(CHOICE_KEY, "done"); } catch { /* Storage is optional for guest play. */ }
}

function hasChosen() {
  try { return localStorage.getItem(CHOICE_KEY) === "done"; } catch { return false; }
}

type CatanEntry = { returnTo: string; inLobby: boolean; onNotice: (message: string) => void };

export function useGamesonAccount(catan?: CatanEntry) {
  const isHome = !catan;
  const [account, setAccount] = useState<AccountState | null>();
  const [source, setSource] = useState<DialogSource | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const params = new URLSearchParams(window.location.search);
      if (isHome && ["lobby", "join", "local"].some(key => params.has(key))) return;
      const login = params.get("login");
      const result = await fetchAccount().catch(() => null);
      if (!active) return;
      setAccount(result);
      if (result?.profile) rememberChoice();
      if (login) {
        const current = new URL(window.location.href);
        current.searchParams.delete("login");
        window.history.replaceState(window.history.state, "", current);
        setSource(login === "success" && result?.profile ? "login" : "error");
      } else if (isHome && result?.profile && result.guestWins) {
        setSource("login");
      } else if (isHome && !hasChosen() && !result?.profile) {
        setSource("welcome");
      }
    };
    void load();
    // Returning from another page can restore the old DOM, even after a sign-in.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setSource(null);
        void load();
      }
    };
    window.addEventListener("pageshow", restored);
    return () => { active = false; window.removeEventListener("pageshow", restored); };
  }, [isHome]);

  const profile = account?.profile;
  const importFor = account?.initialPhoto && !profile?.avatar ? profile?.id : undefined;
  useEffect(() => {
    if (!importFor) return;
    let active = true;
    async function importPhoto(id: string) {
      const response = await fetch("/api/account/photo", {
        headers: { "X-Gameson-Account": id },
        cache: "no-store", mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      const avatar = await readPhoto(await response.blob());
      if (!active) return null;
      const next = await updateAccount(id, { action: "initial-photo", avatar });
      return next.profile?.avatar ?? null;
    }

    // A provider can have no photo. Keep the profile and guest wins usable throughout.
    void importPhoto(importFor).catch(() => null).then(avatar => {
      if (!active) return;
      setAccount(current => {
        if (!current?.initialPhoto || current.profile?.id !== importFor || current.profile.avatar) return current;
        return { ...current, initialPhoto: false, profile: { ...current.profile, avatar } };
      });
    });
    return () => { active = false; };
  }, [importFor]);

  const open = () => setSource("button");
  const close = () => {
    rememberChoice();
    setSource(null);
    if (source === "button") requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  function applyAccount(next: AccountState, changedPhoto = false) {
    setAccount(current => {
      // A claim, skip or name update can finish before or after the background import.
      if (changedPhoto || !current?.profile || next.profile?.id !== current.profile.id || next.profile.avatar) return next;
      return { ...next, initialPhoto: current.initialPhoto, profile: { ...next.profile, avatar: current.profile.avatar } };
    });
    if (profile && !next.profile && catan?.inLobby) {
      catan.onNotice("Abgemeldet. Dein Platz und die Wertung bleiben in dieser Lobby gleich.");
    }
  }
  async function logout() {
    if (!profile || !catan || loggingOut) return;
    setLoggingOut(true);
    try {
      applyAccount(await updateAccount(profile.id, { action: "logout" }));
      requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
    } catch (error) {
      catan.onNotice(error instanceof Error ? error.message : "Abmelden fehlgeschlagen. Bitte versuche es erneut.");
    } finally { setLoggingOut(false); }
  }
  return {
    profileName: profile?.name,
    openLogin: !profile && account !== undefined ? open : undefined,
    profileButton: profile && (
      <button ref={trigger} type="button" className="gameson-profile-button" onClick={open} disabled={loggingOut} aria-haspopup="dialog" aria-label={`Profil von ${profile.name} bearbeiten`} title="Kontoeinstellungen">
        <Avatar photo={profile.avatar} />
        <bdi>{profile.name}</bdi>
        <Pencil size={15} aria-hidden="true" />
      </button>
    ),
    logoutButton: catan && profile && (
      <button type="button" className="gameson-install-button" onClick={logout} disabled={loggingOut}>
        <LogOut size={17} aria-hidden="true" /> Abmelden
      </button>
    ),
    loginButton: !profile && (
      <button ref={trigger} type="button" className="gameson-install-button" onClick={open} aria-haspopup="dialog" disabled={account === undefined}>
        <LogIn size={17} aria-hidden="true" /> Anmelden
      </button>
    ),
    accountDialog: source && <AccountDialog key={profile?.id} account={account ?? null} onChange={applyAccount} source={source} onClose={close} catan={catan} />,
  };
}

function Avatar({ photo }: { photo: string | null }) {
  return <span className="gameson-avatar" aria-hidden="true">
    {photo ? <picture><img src={photo} alt="" width={160} height={160} /></picture> : <UserRound />}
  </span>;
}

// Crop at the centre and send only a small, re-encoded preview without photo metadata.
async function readPhoto(file: Blob) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Wähle ein Foto im Format JPG, PNG oder WebP.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Das Foto darf höchstens 12 MB groß sein.");
  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (!ctx || !size) throw new Error();
    ctx.fillStyle = "#f5f1e8";
    ctx.fillRect(0, 0, 160, 160);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 160, 160);
    const result = canvas.toDataURL("image/jpeg", 0.86);
    if (!result.startsWith("data:image/jpeg;base64,") || result.length > 75000) throw new Error();
    return result;
  } catch {
    throw new Error("Das Foto konnte nicht geladen werden. Probiere ein anderes.");
  } finally { URL.revokeObjectURL(image.src); }
}

function AccountDialog({ account, onChange, source, onClose, catan }: {
  account: AccountState | null;
  onChange: (value: AccountState, changedPhoto?: boolean) => void;
  source: DialogSource;
  onClose: () => void;
  catan?: CatanEntry;
}) {
  const profile = account?.profile;
  // Tapping the avatar in Catan always opens settings. Offer guest wins on sign-in.
  const wins = profile && (!catan || source === "login") ? account.guestWins : 0;
  const [name, setName] = useState(profile?.name ?? "");
  // undefined follows the saved photo, null explicitly removes it.
  const [draftPhoto, setDraftPhoto] = useState<string | null>();
  const avatar = draftPhoto === undefined ? profile?.avatar ?? null : draftPhoto;
  const importing = account?.initialPhoto && !profile?.avatar && draftPhoto === undefined;
  const photoProviders = account?.providers.filter(provider => provider !== "apple").map(provider => providerNames[provider]).join(" oder ");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(source === "error" ? "Die Anmeldung hat nicht geklappt. Versuche es erneut oder spiele als Gast." : "");
  const [message, setMessage] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : "Das hat nicht geklappt. Bitte versuche es erneut."); }
    finally { setBusy(false); }
  }

  function submit(action: "profile" | "claim" | "skip" | "logout") {
    if (!profile) return;
    void run(async () => {
      const next = await updateAccount(profile.id, action === "profile" ? { action, name: name.trim(), avatar: draftPhoto } : { action });
      onChange(next, action === "profile" && draftPhoto !== undefined);
      if (action === "claim") setMessage(wins === 1 ? "Ein Catan-Sieg übernommen." : `${wins} Catan-Siege übernommen.`);
      if (action === "profile" || action === "logout") onClose();
    });
  }

  function retry() {
    void run(async () => {
      const next = await fetchAccount();
      setName(next.profile?.name ?? "");
      onChange(next);
    });
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="game-dialog gameson-account-dialog" showCloseButton={false}
      onPointerDownOutside={event => { if (source === "welcome" || wins) event.preventDefault(); }}>
      <header>
        <div className="gameson-account-brand">
          {wins ? <Trophy aria-hidden="true" /> : <Dices aria-hidden="true" />} Gameson
        </div>
        {source !== "welcome" && !wins && <button className="gameson-account-close" type="button" aria-label="Schließen" onClick={onClose} disabled={busy}><X size={20} /></button>}
      </header>
      {wins && profile ? <>
        <DialogTitle>{wins === 1 ? "Einen Gastsieg" : `${wins} Gastsiege`} übernehmen?</DialogTitle>
        <DialogDescription>
          Du schreibst {wins === 1 ? "den Catan-Sieg" : "alle Catan-Siege"} aus diesem Browser dem Profil <strong><bdi>{profile.name}</bdi></strong> gut.
          Auf geteilten Geräten können auch Siege anderer Personen dabei sein.
        </DialogDescription>
        <div className="gameson-account-actions">
          <button type="button" className="gameson-account-primary" disabled={busy} onClick={() => submit("claim")}>{wins === 1 ? "Sieg übernehmen" : "Alle übernehmen"}</button>
          <button type="button" disabled={busy} onClick={() => submit("skip")}>Überspringen</button>
        </div>
      </> : profile ? <>
        <DialogTitle>Dein Profil</DialogTitle>
        <DialogDescription>Dein Profilname und dein Foto sind in der Catan-Rangliste öffentlich sichtbar.</DialogDescription>
        {catan?.inLobby && <p>Dein Rundenname bleibt erhalten. Ein Kontowechsel gilt für Siege erst beim nächsten Lobbybeitritt.</p>}
        {message && <p role="status">{message}</p>}
        <form onSubmit={event => { event.preventDefault(); if (!busy && name.trim()) submit("profile"); }}>
          <div className="gameson-account-photo">
            <Avatar photo={avatar} />
            <input ref={inputRef} type="file" hidden aria-label="Profilfoto auswählen" accept="image/jpeg,image/png,image/webp" disabled={busy}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void run(async () => setDraftPhoto(await readPhoto(file)));
              }} />
            <div>
              <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}><Camera size={18} aria-hidden="true" /> {avatar ? "Foto ändern" : "Foto hochladen"}</button>
              {(avatar || importing) && <button type="button" disabled={busy} onClick={() => setDraftPhoto(null)}>Foto entfernen</button>}
            </div>
          </div>
          {importing && <p className="gameson-photo-loading" role="status">Profilfoto wird übernommen …</p>}
          <label htmlFor="gameson-profile-name">Profilname</label>
          <input id="gameson-profile-name" autoComplete="nickname" value={name} onChange={event => setName(event.target.value)} maxLength={24} required disabled={busy} aria-describedby="gameson-profile-hint" />
          <p id="gameson-profile-hint">Für jede Catan-Partie kannst du einen anderen Namen wählen.</p>
          <div className="gameson-account-actions">
            <button type="submit" className="gameson-account-primary" disabled={busy || !name.trim()}>Profil speichern</button>
            <button type="button" disabled={busy} onClick={() => submit("logout")}><LogOut size={17} aria-hidden="true" /> Abmelden</button>
          </div>
        </form>
      </> : <>
        <DialogTitle>{source === "welcome" ? "Wie möchtest du spielen?" : "Bei Gameson anmelden"}</DialogTitle>
        <DialogDescription>
          {catan?.inLobby
            ? "Du kehrst nach der Anmeldung an deinen Platz zurück. Siege zählen ab deinem nächsten Lobbybeitritt direkt für dein Profil."
            : "Mit einem Profil erscheinen deine Online-Siege in der globalen Catan-Rangliste. Du kannst dich auch später anmelden."}
        </DialogDescription>
        <div className="gameson-account-actions">
          {account?.providers.length ? <>
            {account.providers.map(provider => (
              <a key={provider} href={`/api/auth?${new URLSearchParams(catan ? { provider, returnTo: catan.returnTo } : { provider })}`} onClick={rememberChoice}>
                Mit {providerNames[provider]} anmelden <ArrowUpRight size={18} aria-hidden="true" />
              </a>
            ))}
            {photoProviders && <p>Beim ersten Anmelden übernehmen wir dein Foto von {photoProviders}, falls verfügbar. Es erscheint in der öffentlichen Catan-Rangliste. Du kannst es jederzeit ändern oder entfernen.</p>}
          </> : <>
            <p>Die Anmeldung ist gerade nicht verfügbar.</p>
            <button type="button" disabled={busy} onClick={retry}>Erneut versuchen</button>
          </>}
          <span className="gameson-account-divider">oder</span>
          <button type="button" className="gameson-account-primary" onClick={onClose}>Ohne Konto fortfahren</button>
        </div>
        <div className="gameson-account-legal">
          <a href="/datenschutz" target="_blank" rel="noreferrer">Datenschutz</a>
          <a href="/nutzungsbedingungen" target="_blank" rel="noreferrer">Nutzungsbedingungen</a>
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </DialogContent>
  </Dialog>;
}
