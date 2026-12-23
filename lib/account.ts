export type Profile = { id: string; name: string; avatar: string | null };
export type Provider = "steam" | "google" | "apple";
export type ProfileVisibility = { leaderboard: boolean; avatar: boolean };
export type AccountState = {
  profile: Profile | null;
  guestWins: number;
  providers: Provider[];
  initialPhoto?: boolean;
  visibility?: ProfileVisibility;
  shareCatanPhoto?: boolean;
  wins?: number;
  recentLogin?: boolean;
};
export const DELETE_CONFIRMATION = "LÖSCHEN";
export type AccountAction = { action: "profile"; name: string; avatar?: string | null; visibility?: { leaderboard?: boolean; avatar: boolean }; shareCatanPhoto?: boolean }
  | { action: "delete"; confirmation: string }
  | { action: "claim" | "skip" | "logout" };
export type LeaderboardEntry = Profile & { rank: number; wins: number };
export type LeaderboardPage = { entries: LeaderboardEntry[]; hasMore: boolean; myId: string | null };
export const LEADERBOARD_PAGE_SIZE = 20;

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(12000), ...init })
    .catch(() => { throw new Error("Gameson ist gerade nicht erreichbar. Prüfe deine Verbindung."); });
  const result = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !result) throw new Error(result?.error ?? "Das hat leider nicht geklappt. Bitte versuche es erneut.");
  return result;
}

export const fetchAccount = () => requestJson<AccountState>("/api/account");
export const updateAccount = (accountId: string, payload: AccountAction) => requestJson<AccountState>("/api/account", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, accountId }),
});
export async function downloadAccount(accountId: string) {
  const data = await requestJson("/api/account", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "export", accountId }),
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  link.download = "gameson-konto.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export const fetchLeaderboard = (offset: number) => requestJson<LeaderboardPage>(`/api/catan/leaderboard?offset=${offset}`);
