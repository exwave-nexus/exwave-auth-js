# @exwave-nexus/auth

Exwave Auth for any JavaScript: sign-up, email verification, sign-in,
password reset and sessions, in browsers, Bun and Node. No framework: the
framework packages build on this one.

| Package | For |
| --- | --- |
| `@exwave-nexus/auth` | The clients, the messages and the server side (this package) |
| [`@exwave-nexus/auth-react`](https://www.npmjs.com/package/@exwave-nexus/auth-react) | React: the provider and the hooks |
| [`@exwave-nexus/auth-nextjs`](https://www.npmjs.com/package/@exwave-nexus/auth-nextjs) | Next.js App Router: the session in an httpOnly cookie |
| [`@exwave-nexus/auth-mock`](https://www.npmjs.com/package/@exwave-nexus/auth-mock) | A local Exwave Auth for development and tests |
| [`create-exwave`](https://www.npmjs.com/package/create-exwave) | `npm create exwave`: a new Next.js or Vite app, ready to run |

Full guide: <https://www.exwave.net/docs/auth/get-started/>

```bash
npm install @exwave-nexus/auth
```

Your publishable key is in **Nexus → Auth**: it holds no secret. In **Nexus →
Auth → Settings**, add your site's origins to the Redirect URLs, so
verification and password reset links can land on them.

## In the browser

```ts
import { createExwaveAuth } from "@exwave-nexus/auth";

const auth = createExwaveAuth({ publishableKey: "exw_pk_..." });

auth.onAuthStateChange((event, session) => render(session?.user ?? null));
await auth.signIn({ login: "ada@example.com", password: "..." });
```

The browser talks to Exwave Auth. The session survives reloads (the refresh
token is in `localStorage`, or the `storage` you pass) and is shared between
tabs.

`createExwaveRouteClient()` makes the same calls to your server's
`/api/exwave` routes instead, when the session lives in an httpOnly cookie
(see [On your server](#on-your-server)).

| Method | Does |
| --- | --- |
| `signUp({ displayName, email, password })` | Creates the account and emails a verification link |
| `resendVerification({ email })` | Sends the verification link again |
| `signIn({ login, password })` | Signs in with an email or username |
| `handleEmailLink()` | On the page an email link opens: verifies, or returns the reset code |
| `resetPassword({ email })`, `confirmPasswordReset(...)` | Emails a reset link, then sets the new password |
| `signOut({ everywhere })` | Signs out here, or on every device |
| `getSession()`, `onAuthStateChange(listener)` | The session now, and every change |
| `getConfig()` | The platform's settings, such as its password policy |

## Messages

`@exwave-nexus/auth/messages` says errors, password rules and sign-out reasons
in English, for your own screens:

```ts
import { describeError } from "@exwave-nexus/auth/messages";

await auth.signIn(input).catch((error) => show(describeError(error)));
```

Pass `messages` to change any of them, or translate them all.

## On your server

`@exwave-nexus/auth/server` keeps the session in a sealed httpOnly cookie,
with the Web `Request` and `Response` of any runtime. Mount
`handleAuthRequest(auth, request, action)` at `/api/exwave/*` and point a route
client at it. On Next.js, `@exwave-nexus/auth-nextjs` does all of it.

## Games: player access tokens

A player access token (PAT) is a short-lived token a game sends to its game
servers. Get one from the signed-in session, and check it on the game server:

```ts
const token = await auth.getPlayerAccessToken();

import { verifyPlayerAccessToken } from "@exwave-nexus/auth/server";
const { userId } = await verifyPlayerAccessToken(token, {
  publishableKey: "exw_pk_...",
});
```

`verifyPlayerAccessToken` only accepts players with an Exwave Auth account.
For players who sign in any other way, use `createTokenVerifier` below.

## Games: players your own backend signs in

If you already have player accounts, your backend can sign players in itself.
It checks who the player is, and then it asks Exwave for a token for that
player. To do this, it needs an API key, which you create in **Nexus → API
Keys** with **Auth** checked on the **Player** row. Keep this key on your
backend and never put it in a game build, because anyone who has it can sign in
as any player.

```ts
import { createTokenIssuer } from "@exwave-nexus/auth/server";

const issuer = createTokenIssuer({
  apiKey: process.env.EXWAVE_API_KEY,
  platform: process.env.EXWAVE_PLATFORM_ID,
});

// Pass your own ID for the player, after you have checked who they are.
const { accessToken, expiresIn } = await issuer.issueTrusted("player-42");
```

Send `accessToken` to the game. The token expires after `expiresIn` seconds,
which is never more than 900, so the game must ask your backend for a new one
before that.

The game then sends this token when it calls your backend or your game server.
You can check the token there without an API key:

```ts
import { createTokenVerifier } from "@exwave-nexus/auth/server";

const verifier = createTokenVerifier({
  platformId: process.env.EXWAVE_PLATFORM_ID,
});

const player = await verifier.verify(token);
player.playerId; // "player-42"
player.method; // "trusted"
```

`verify` throws `invalid_token` when the token is expired, forged or from
another game. It accepts players from every sign-in method, such as `managed`,
`steam` or `eos`. Two players who use different methods can have the same
`playerId`, so save each player under `player.key`, which also contains the
method (`trusted:player-42`).

`createTokenIssuer` was called `createPlayerTokens` up to version 0.4.3. The old
name still works, but it is deprecated.

## Errors

Calls throw an `ExwaveAuthError` with a `code`. `describeError(error)` says it
in words.

| Code | Meaning |
| --- | --- |
| `invalid_credentials` | Wrong login or password |
| `email_not_verified` | The user hasn't opened the verification link yet |
| `player_locked` | The account was locked in Nexus (the session ends with `account_locked`) |
| `not_invited` | The user isn't a tester of this environment, such as `dev`: add their email in Nexus → Auth → Testers |
| `email_taken` | Sign-up with an email that's already in use |
| `weak_password` | The password breaks the platform's rules, listed in `error.failedRules` |
| `invalid_code` | The email link was already used or has expired |
| `invalid_redirect_to` | The page's origin isn't the Site URL or a Redirect URL in Nexus |
| `site_url_required` | An email had nowhere to link to: no `redirectTo`, and no Site URL in Nexus |
| `rate_limited` | Too many attempts: retry after `error.retryAfter` seconds |
| `unauthorized` | On your server: the API key is wrong, revoked or expired |
| `permission_denied` | The API key lacks a permission: **Auth** on the **Player** row for `issueTrusted` |
| `platform_not_found` | The platform doesn't exist, or the API key can't use it |
| `invalid_token` | The player token is expired, forged or from another platform |
| `network_error` | Exwave couldn't be reached: try again |

## Upgrading

From 0.2, React and Next.js have their own packages:

| 0.2 | 0.3 |
| --- | --- |
| `@exwave-nexus/auth/react` | `@exwave-nexus/auth-react` |
| `@exwave-nexus/auth/next` | `@exwave-nexus/auth-nextjs` |
| `@exwave-nexus/auth/next/client` | `@exwave-nexus/auth-nextjs/client` |

Nothing else changed: install the new package and change the imports.

From 0.1, "player" became "user": `Player` is `User`, `session.player` is
`session.user`, `getPlayer()` is `getUser()`, and the sign-out reason
`player_locked` is `account_locked` (the error code stays `player_locked`).
The player access token API keeps its names.
