# Optional sign-in for Gameson

Guests can play without configuring any provider. Gameson uses the provider and
its verified user ID to find the account. Signing in through a different provider
creates a separate profile. New and existing profiles are private by default.

## How Catan wins count

The Catan entry page links to a public leaderboard. A finished online match
awards one win, including in private lobbies. Only players who opt in under
**Profil und Siege öffentlich zeigen** and save their settings participate.
The public list includes the generated Gameson profile ID, current name,
rank and total wins. Tied players share a rank. Private profiles do not affect
ranks or pagination. **Dieses Foto ebenfalls veröffentlichen** is a separate
choice for the current photo. Replacing the photo resets this permission.
Turning off the listing also removes the photo from the leaderboard.

Gameson binds the account or guest to the seat when creating or joining the
lobby. Changing the round name never changes who earns the win. Leave and
rejoin before the next game to switch accounts. Local games, spectators and
old seats without an account or guest identifier do not earn wins.

Spectating starts disabled even in discoverable lobbies. The host can allow
spectators for a single match. A discoverable match can then appear in the
worldwide list. A hidden match requires the invitation code or link as well.
Spectators see round names and public moves independently of profile settings.

**Profilfoto in Catan-Lobbys und Partien zeigen** lets other players in
the lobby and match see the current photo next to the round name. When the
host allows spectators, the photo also appears for spectators and in that
match's lobby overview. This option starts off, even for photos already
visible on the leaderboard. Players can withdraw either permission separately
with **Profil speichern**. Selecting a new photo clears both photo choices.

After signing in, a player can transfer **all** pending wins associated with
the current browser's guest cookie. Transfer leaves profile visibility unchanged.
Guest wins expire individually after 365 days. The browser cookie lasts up to
365 days from issuance and can expire earlier than a recent win. On a
shared device this can include wins by other people. Skipping leaves them
available to another account. Gameson asks the same account again only after
another guest win. Clearing site data or changing browser can prevent recovery.

The Worker creates and upgrades the tables through `ensureSchema`. The
[account](../drizzle/0016_catan_accounts.sql), [initial photo](../drizzle/0017_initial_photos.sql),
[privacy](../drizzle/0018_privacy.sql) and [Catan photo](../drizzle/0020_catan_photos.sql)
migrations document these changes.
The Ubuntu update needs no separate migration command. The database keeps a
hash of the provider identity separate from the profile fields. An entry in
`account_public_profiles` records when the player granted leaderboard publication
and, optionally, when the current photo was approved. The separate
`account_catan_photos` table records when the player shared the current photo
in Catan. Sessions expire after 90 days.

## Set up the providers

Use the public HTTPS address of the site. For example, a site at
`https://games.example.com` uses the exact callback URL
`https://games.example.com/api/auth/callback` for both Google and Apple.

* **Steam** works by default over HTTPS and on loopback addresses. Gameson asks
  [Steam OpenID](https://steamcommunity.com/dev) to confirm the SteamID.
  Signing in needs no Steam Web API key.
* **Google** needs a [web OAuth client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
  Register the callback as an authorized redirect URI. Set `GOOGLE_CLIENT_ID`
  and `GOOGLE_CLIENT_SECRET`. Gameson requests the [OpenID Connect scopes](https://developers.google.com/identity/openid-connect/openid-connect)
  `openid profile` and uses only the verified `sub` claim for identity.
  The optional [Google sign-in logo](../assets/branding/gameson-google.png) is a
  120 × 120 PNG exported from the [Gameson island artwork](../assets/branding/gameson-island.png).
  Google applies this branding to the whole OAuth project and [reviews logos for
  external production apps](https://support.google.com/cloud/answer/15549049).
* **Apple** requires an [existing App Store app with Sign in with Apple](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple).
  [Associate a Services ID](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web/)
  with its primary App ID and register the domain and callback. Use the Services
  ID as `APPLE_CLIENT_ID` and a signed client secret JWT as `APPLE_CLIENT_SECRET`.
  Renew the JWT before it expires. Keep the signing key outside Gameson.
  Apple requires a public domain. The callback uses a GET request with a code
  and requests no name or email.

## Initial profile photo

When creating an account, Gameson looks for a Google picture in the verified
ID token or a public Steam avatar. Steam uses [GetPlayerSummaries](https://partner.steamgames.com/doc/webapi/ISteamUser)
if the Worker has a `STEAM_WEB_API_KEY` secret. Otherwise it tries Valve's
[legacy community XML](https://partner.steamgames.com/documentation/community_data).
An unavailable picture never prevents sign-in.

The server accepts an image URL only from the provider's avatar hosts.
The URL is usable for up to ten minutes. Only clicking **Anbieterfoto übernehmen**
requests the image through Gameson. The browser crops the preview to a 160 × 160
JPEG, just like a manual upload. The player saves it with **Profil speichern**.
Saving or removing a photo clears the pending address. An expired address is
removed on the next sign-in or daily cleanup. Later sign-ins preserve the
player's choice.

## Export and deletion

**Daten herunterladen** downloads a JSON copy of the signed-in player's profile,
publication timestamps, session expiry times, pending photo import metadata,
wins, linked Catan seats, skipped-win counts and unclaimed wins for the current
browser. It excludes credentials, hashes, photo source URLs and invitation codes.

**Konto löschen** requires a sign-in within the past ten minutes and the
confirmation **LÖSCHEN**. The account, photo, publication settings, all sessions,
associated wins and skip records are removed in one transaction. Linked Catan
seats lose their account association. Existing players can continue using their
round names until the lobby is removed. Unclaimed wins for a shared browser,
device storage and the provider account are independent.

The [daily maintenance job](maintenance.md) removes expired records after a
verified encrypted backup. On successful backup runs, archives older than
14 days are removed. A restore must account for later deletions and changes
to visibility before reopening the site.

## Configure the Worker

The [Ubuntu setup](../scripts/setup-ubuntu.sh) runs `workerd` on loopback and
sets `GAMESON_ORIGIN` to the public HTTPS origin. Its [Nginx configuration](../scripts/render-nginx.sh)
sets the host, scheme and client IP and disables access logs for this site.
Keep callback query strings out of any upstream logs or monitoring systems.
They can contain one-time authorization codes.

On Ubuntu, setup creates `/etc/gameson/login.env` if needed. Store only the
configured provider credentials in this file, one `NAME=value` per line.
Keep it owned by root with mode `0600`. The systemd unit passes a private copy
to `workerd` with `LoadCredential`. The setup script handles the previous
Wrangler override and reuses the configured environment file. There is no
need to maintain an `ExecStart` override. Routine updates keep the file.

Only when adding or rotating credentials, edit the file and restart the service.

```bash
sudoedit /etc/gameson/login.env
sudo systemctl restart gameson.service
```

For local development, use a Git-ignored `.dev.vars` file. On hosted Workers,
use [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
for credentials and set `GAMESON_ORIGIN` to the canonical origin.

## Verify the setup

Check `GET /api/account` on the public site. Its `providers` array shows which
buttons are enabled. It cannot verify that credentials are valid. Test a real
sign-in, sign out, then sign in again with the same provider to confirm the
profile is retained. Cancelling should return to Gameson without changing the
session. The latest login attempt in each browser expires after ten minutes.

Run `node --test tests/social-auth.test.mjs tests/catan-api.test.mjs tests/account-privacy.test.mjs`
to check provider callbacks, publication, export, deletion and transaction
rollback with simulated sign-in data and temporary databases.
