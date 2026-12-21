import { ensureSchema, getD1 } from "../../../../db";
import { LEADERBOARD_PAGE_SIZE, type LeaderboardEntry } from "../../../../lib/account";
import { currentAccountId } from "../../../../lib/account-server";

export const runtime = "edge";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    return Response.json({ error: "Ungültige Seite." }, { status: 400, headers });
  }
  try {
    await ensureSchema();
    // Rank before pagination. The stable secondary order only breaks display ties.
    const [page, myId] = await Promise.all([
      getD1().prepare(`
        WITH ranked AS (
          SELECT account_id, avatar_published_at, COUNT(*) AS wins, RANK() OVER (ORDER BY COUNT(*) DESC) AS rank
          FROM catan_wins JOIN account_public_profiles USING (account_id)
          GROUP BY account_id, avatar_published_at
          ORDER BY wins DESC, account_id LIMIT ? OFFSET ?
        )
        SELECT a.id, a.name, CASE WHEN r.avatar_published_at IS NOT NULL THEN a.avatar END AS avatar, r.wins, r.rank FROM ranked r
        JOIN accounts a ON a.id = r.account_id ORDER BY r.wins DESC, a.id
      `).bind(LEADERBOARD_PAGE_SIZE + 1, offset).all<LeaderboardEntry>(),
      currentAccountId(request),
    ]);
    const entries = page.results ?? [];
    return Response.json({ entries: entries.slice(0, LEADERBOARD_PAGE_SIZE), hasMore: entries.length > LEADERBOARD_PAGE_SIZE, myId }, { headers });
  } catch {
    return Response.json({ error: "Die Rangliste ist gerade nicht erreichbar." }, { status: 503, headers });
  }
}
