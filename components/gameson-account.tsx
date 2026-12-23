"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Camera, Dices, Download, LogIn, LogOut, Pencil, Trash2, Trophy, UserRound, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { LegalLinks } from "@/components/gameson-footer";
import { DELETE_CONFIRMATION, downloadAccount, fetchAccount, updateAccount, type AccountState } from "@/lib/account";
import "./gameson-account.css";

const CHOICE_KEY = "gameson:entry-choice";
const providerNames = { google: "Google", apple: "Apple", steam: "Steam" };
type DialogSource = "welcome" | "button" | "login" | "error" | "deleted";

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
  const open = () => setSource("button");
  const close = () => {
    rememberChoice();
    setSource(null);
    if (source === "button") requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  };
  function applyAccount(next: AccountState, deleted = false) {
    setAccount(next);
    if (deleted) setSource("deleted");
    else if (profile && !next.profile && catan?.inLobby) {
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
    profile,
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
  onChange: (value: AccountState, deleted?: boolean) => void;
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
  const [publicProfile, setPublicProfile] = useState(account?.visibility?.leaderboard ?? false);
  const [publicPhoto, setPublicPhoto] = useState(account?.visibility?.avatar ?? false);
  const [shareCatanPhoto, setShareCatanPhoto] = useState(account?.shareCatanPhoto ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const canImport = account?.initialPhoto && !avatar && draftPhoto === undefined;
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

  function changePhoto(photo: string | null) {
    setDraftPhoto(photo);
    setPublicPhoto(false);
    setShareCatanPhoto(false);
  }

  function importPhoto() {
    if (!profile || !canImport) return;
    void run(async () => {
      const response = await fetch("/api/account/photo", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Gameson-Account": profile.id }, body: "{}",
        cache: "no-store", mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Das Foto ist nicht mehr verfügbar. Du kannst ein Bild hochladen.");
      changePhoto(await readPhoto(await response.blob()));
    });
  }

  function submit(action: "profile" | "claim" | "skip" | "logout" | "delete") {
    if (!profile) return;
    void run(async () => {
      // Only update the chosen permission, so a stale tab cannot restore the other.
      // A replacement or removal resets both choices, even for an identical upload.
      const profileChanged = publicProfile !== Boolean(account.visibility?.leaderboard);
      const rankingChanged = draftPhoto !== undefined || profileChanged || publicPhoto !== Boolean(account.visibility?.avatar);
      const catanChanged = draftPhoto !== undefined || shareCatanPhoto !== Boolean(account.shareCatanPhoto);
      const grantPhoto = (rankingChanged && publicPhoto) || (catanChanged && shareCatanPhoto);
      const next = await updateAccount(profile.id, action === "profile" ? {
        action, name: name.trim(), avatar: grantPhoto ? avatar : draftPhoto,
        visibility: rankingChanged ? { leaderboard: profileChanged ? publicProfile : undefined, avatar: publicPhoto } : undefined,
        shareCatanPhoto: catanChanged ? shareCatanPhoto : undefined,
      } : action === "delete" ? { action, confirmation } : { action });
      onChange(next, action === "delete");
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

  const loginLinks = account?.providers.map(provider => (
    <a key={provider} href={`/api/auth?${new URLSearchParams(catan ? { provider, returnTo: catan.returnTo } : { provider })}`} onClick={rememberChoice}>
      Mit {providerNames[provider]} anmelden <ArrowUpRight size={18} aria-hidden="true" />
    </a>
  ));

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="game-dialog gameson-account-dialog" showCloseButton={false}
      onPointerDownOutside={event => { if (source === "welcome" || wins) event.preventDefault(); }}>
      <header>
        <div className="gameson-account-brand">
          {wins ? <Trophy aria-hidden="true" /> : <Dices aria-hidden="true" />} Gameson
        </div>
        {source !== "welcome" && !wins && <button className="gameson-account-close" type="button" aria-label="Schließen" onClick={onClose} disabled={busy}><X size={20} /></button>}
      </header>
      {source === "deleted" ? <>
        <DialogTitle>Konto gelöscht</DialogTitle>
        <DialogDescription>Du bist auf allen Geräten abgemeldet. In laufenden Partien kannst du mit deinem Rundennamen weiterspielen.</DialogDescription>
        <div className="gameson-account-actions">
          <button type="button" className="gameson-account-primary" onClick={onClose}>Schließen</button>
        </div>
      </> : confirmDelete && profile ? <>
        <DialogTitle>Konto löschen?</DialogTitle>
        <DialogDescription>
          Du löschst das Profil <strong><bdi>{profile.name}</bdi></strong> mit Foto und allen zugeordneten Siegen endgültig.
          Alle Sitzungen enden. Deine Plätze und Rundennamen bleiben bis zur Löschung der jeweiligen Lobby ohne Kontobezug erhalten.
        </DialogDescription>
        {account.recentLogin ? <div className="gameson-account-actions">
          <label htmlFor="gameson-confirm-delete">Gib zur Bestätigung {DELETE_CONFIRMATION} ein.</label>
          <input id="gameson-confirm-delete" value={confirmation} onChange={event => setConfirmation(event.target.value)}
            autoComplete="off" disabled={busy} />
          <button type="button" className="gameson-account-delete" disabled={busy || confirmation !== DELETE_CONFIRMATION} onClick={() => submit("delete")}>
            <Trash2 size={17} aria-hidden="true" /> Endgültig löschen
          </button>
        </div> : null}
        <div className="gameson-account-actions">
          {(!account.recentLogin || error) && <>
            <p>Melde dich mit demselben Konto erneut an. Öffne dann innerhalb von zehn Minuten „Konto löschen“ in deinem Profil.</p>
            {loginLinks}
          </>}
          <button type="button" disabled={busy} onClick={() => { setConfirmation(""); setError(""); setConfirmDelete(false); }}>Abbrechen</button>
        </div>
      </> : wins && profile ? <>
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
        <DialogDescription>{account.wins === 1 ? "Ein Catan-Sieg" : `${account.wins ?? 0} Catan-Siege`}. Zugelassene Zuschauer sehen deinen Rundennamen.</DialogDescription>
        {catan?.inLobby && <p>Ein Kontowechsel zählt erst beim nächsten Lobbybeitritt.</p>}
        {message && <p role="status">{message}</p>}
        <form onSubmit={event => { event.preventDefault(); if (!busy && name.trim()) submit("profile"); }}>
          <div className="gameson-account-photo">
            <Avatar photo={avatar} />
            <input ref={inputRef} type="file" hidden aria-label="Profilfoto auswählen" accept="image/jpeg,image/png,image/webp" disabled={busy}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void run(async () => changePhoto(await readPhoto(file)));
              }} />
            <div>
              <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}><Camera size={18} aria-hidden="true" /> {avatar ? "Foto ändern" : "Foto hochladen"}</button>
              {canImport && <button type="button" disabled={busy} onClick={importPhoto}>Anbieterfoto übernehmen</button>}
              {avatar && <button type="button" disabled={busy} onClick={() => changePhoto(null)}>Foto entfernen</button>}
            </div>
          </div>
          <label htmlFor="gameson-profile-name">Profilname</label>
          <input id="gameson-profile-name" autoComplete="nickname" value={name} onChange={event => setName(event.target.value)} maxLength={24} required disabled={busy} />
          {avatar && <fieldset className="gameson-account-privacy" disabled={busy}>
            <legend>Foto im Spiel</legend>
            <label>
              <input type="checkbox" checked={shareCatanPhoto} aria-describedby="gameson-catan-photo-hint"
                onChange={event => setShareCatanPhoto(event.target.checked)} />
              Profilfoto in Catan-Lobbys und Partien zeigen
            </label>
            <p id="gameson-catan-photo-hint">Deine Mitspielenden sehen dieses Foto. Ist Zuschauen erlaubt, sehen es auch Zuschauer und alle, die die Lobbyübersicht öffnen.</p>
          </fieldset>}
          <fieldset className="gameson-account-privacy" disabled={busy}>
            <legend>Globale Catan-Rangliste</legend>
            <label>
              <input type="checkbox" checked={publicProfile} aria-describedby="gameson-ranking-hint"
                onChange={event => { setPublicProfile(event.target.checked); if (!event.target.checked) setPublicPhoto(false); }} />
              Profil und Siege öffentlich zeigen
            </label>
            <p id="gameson-ranking-hint">Ab dem ersten Sieg sehen alle deinen Profilnamen, Rang und die Anzahl aller Siege, auch aus privaten Runden.</p>
            {avatar && <label>
              <input type="checkbox" disabled={!publicProfile} checked={publicPhoto} onChange={event => setPublicPhoto(event.target.checked)} />
              Dieses Foto ebenfalls veröffentlichen
            </label>}
          </fieldset>
          <div className="gameson-account-actions">
            <button type="submit" className="gameson-account-primary" disabled={busy || !name.trim()}>Profil speichern</button>
            <button type="button" disabled={busy} onClick={() => submit("logout")}><LogOut size={17} aria-hidden="true" /> Abmelden</button>
          </div>
        </form>
        <div className="gameson-account-tools">
          <button type="button" disabled={busy} onClick={() => void run(() => downloadAccount(profile.id))}>
            <Download size={16} aria-hidden="true" /> Daten herunterladen
          </button>
          <button type="button" disabled={busy} onClick={() => { setError(""); setConfirmDelete(true); }}>
            <Trash2 size={16} aria-hidden="true" /> Konto löschen
          </button>
        </div>
      </> : <>
        <DialogTitle>{source === "welcome" ? "Wie möchtest du spielen?" : "Bei Gameson anmelden"}</DialogTitle>
        <DialogDescription>
          {catan?.inLobby
            ? "Du kehrst nach der Anmeldung an deinen Platz zurück. Siege zählen ab deinem nächsten Lobbybeitritt direkt für dein Profil."
            : "Mit einem Profil sammelst du Catan-Siege. Du entscheidest, ob du in der öffentlichen Rangliste erscheinst."}
        </DialogDescription>
        <div className="gameson-account-actions">
          {account?.providers.length ? <>
            {loginLinks}
            {photoProviders && <p>Bei der ersten Anmeldung kannst du ein verfügbares Foto von {photoProviders} ins Profil übernehmen. Dein Profil bleibt zunächst privat.</p>}
          </> : <>
            <p>Die Anmeldung ist gerade nicht verfügbar.</p>
            <button type="button" disabled={busy} onClick={retry}>Erneut versuchen</button>
          </>}
          <span className="gameson-account-divider">oder</span>
          <button type="button" className="gameson-account-primary" onClick={onClose}>Ohne Konto fortfahren</button>
        </div>
        <LegalLinks newTab className="gameson-account-legal" />
      </>}
      {error && <p role="alert">{error}</p>}
    </DialogContent>
  </Dialog>;
}
