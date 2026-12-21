# Optional sign-in for Gameson

Guests can play without configuring any provider. Gameson uses the provider and
its verified user ID to find the account. Signing in through a different provider
creates a separate profile. Players choose their own public name and photo.

## How Catan wins count

The Catan entry page links to a public leaderboard. A finished online match
awards one win, including in private lobbies. Tied players share a rank.
Gameson binds the account or guest to the seat when creating or joining the
lobby. Changing the round name never changes who earns the win. Leave and
rejoin before the next game to switch accounts. Local games, spectators and
old seats without an account or guest identifier do not earn wins.

Guest wins stay off the public leaderboard until the player signs in and
confirms the transfer of **all** pending wins from the same browser. On a
shared device this can include wins by other people. Skipping leaves them
available to another account. Gameson asks the same account again only after
another guest win. Clearing site data or changing browser can prevent recovery.

The Worker creates the tables at startup through `ensureSchema`. The equivalent
[account](../drizzle/0016_catan_accounts.sql) and [initial photo](../drizzle/0017_initial_photos.sql)
migrations are safe to apply to an existing installation. The public profile uses a generated ID and an optional
160 × 160 JPEG thumbnail. The database stores a hash of the provider identity
separately from the public profile fields. Account sessions expire after 90 days.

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

The server accepts an image URL only from the provider's avatar hosts and
holds it for import for up to ten minutes. The signed-in browser fetches
the image through Gameson and crops it to the same JPEG size as a manual
upload. A manual change or removal cancels any pending import. Subsequent
logins leave the photo alone, even when it has been removed.

## Configure the Worker

Set `GAMESON_ORIGIN` to the canonical origin (for example
`https://games.example.com`) to limit logins to that origin. If omitted, Gameson
derives the origin from the request. Behind nginx, keep the Worker on loopback
and overwrite `Host`, `X-Forwarded-Proto` and `X-Real-IP` as in
[`setup-ubuntu.sh`](../scripts/setup-ubuntu.sh). Exclude callback query strings
from access logs because they can contain one-time authorization codes.

Use [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
for credentials. For local development, use a Git-ignored `.dev.vars` file.
The [Ubuntu service](../README.md#ubuntu-hosting-with-https) runs
`wrangler dev` with `dist/server/wrangler.json`. To keep settings across builds,
use a systemd override that copies the service's current `ExecStart` command
and appends [`--env-file /etc/gameson/login.env`](https://developers.cloudflare.com/workers/wrangler/commands/workers/).
Reset `ExecStart=` before replacing it. Give the service user read access to
that file, restrict access to administrators and the service, then reload
systemd and restart the service.

## Verify the setup

Check `GET /api/account` on the public site. Its `providers` array shows which
buttons are enabled. It cannot verify that credentials are valid. Test a real
sign-in, sign out, then sign in again with the same provider to confirm the
profile is retained. Cancelling should return to Gameson without changing the
session. The latest login attempt in each browser expires after ten minutes.

Run `node --test tests/social-auth.test.mjs` to test the callback checks with
simulated provider responses and locally signed test tokens.
