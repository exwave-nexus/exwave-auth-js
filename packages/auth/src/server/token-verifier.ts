import {
  createRemoteJWKSet,
  errors,
  type JWTVerifyGetKey,
  jwtVerify,
} from "jose";
import { ExwaveAuthError } from "../errors";
import { decodePublishableKey } from "../publishable-key";
import type { PlayerAccessTokenClaims } from "../types";
import { PAT_AUDIENCE, PAT_ISSUER } from "./verify";

const AUTH_ORIGIN = "https://auth-prod.exwave.net";
const LEEWAY_SECONDS = 15;
const MAX_LIFETIME_SECONDS = 900;
const MAX_TOKEN_LENGTH = 8192;
const MAX_KEY_LENGTH = 256;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBJECT = /^([a-z][a-z0-9_]{0,31}):([^:]+):(.+)$/;
const CONTROL_CHARACTER = /\p{Cc}/u;

export type TokenVerifierOptions = (
  | {
      /** The ID of your platform. It is a UUID, and the slug does not work here. */
      platformId: string | undefined;
      /** The address of Exwave Auth. You only need to set it in tests. */
      authOrigin?: string;
    }
  | { publishableKey: string }
) & {
  /** @internal */
  jwks?: JWTVerifyGetKey;
  /** @internal */
  now?: () => number;
};

/** The player that a valid token belongs to. */
export interface PlayerIdentity {
  /** The subject of the token, written `<method>:<platform id>:<encoded player ID>`. */
  id: string;
  /**
   * The sign-in method and the player ID, such as `trusted:player-42`. It is
   * unique in your platform, so use it to save the player in your database.
   */
  key: string;
  /**
   * How the player signed in, such as `managed`, `steam` or `eos`. It is
   * `trusted` when your own server signed the player in.
   */
  method: string;
  /**
   * The ID of the player for that sign-in method. When the method is
   * `trusted`, it is the ID that your server passed to `issueTrusted`.
   */
  playerId: string;
  platformId: string;
  organizationId: string;
  /** When the token expires, as a timestamp in milliseconds like `Date.now()`. */
  expiresAt: number;
}

const invalidToken = () => new ExwaveAuthError("invalid_token", 401);

/**
 * Fetches the public keys of Exwave. When that fails, the error is
 * `network_error` and not `invalid_token`, because the token may be valid.
 */
function remoteKeys(authOrigin: string): JWTVerifyGetKey {
  const keys = createRemoteJWKSet(new URL("/orbit/v1/jwks", authOrigin), {
    cacheMaxAge: 5 * 60_000,
    cooldownDuration: 10_000,
  });
  return async (header, token) => {
    try {
      return await keys(header, token);
    } catch (error) {
      if (
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWKSMultipleMatchingKeys
      )
        throw error;
      throw new ExwaveAuthError("network_error");
    }
  };
}

function readPlayer(
  claims: PlayerAccessTokenClaims,
  platformId: string,
): PlayerIdentity | null {
  const { sub, project_id, organization_id, token_use, jti, iat, exp } = claims;
  if (token_use !== "player_access" || !jti || !organization_id) return null;
  if (exp <= iat || exp - iat > MAX_LIFETIME_SECONDS) return null;
  if (project_id?.toLowerCase() !== platformId) return null;
  const [, method, subjectPlatform, encodedId] = SUBJECT.exec(sub) ?? [];
  if (!method || !encodedId || subjectPlatform !== project_id) return null;
  let playerId: string;
  try {
    playerId = decodeURIComponent(encodedId);
  } catch {
    return null;
  }
  const key = `${method}:${playerId}`;
  if (CONTROL_CHARACTER.test(key) || [...key].length > MAX_KEY_LENGTH)
    return null;
  return {
    id: sub,
    key,
    method,
    playerId,
    platformId,
    organizationId: organization_id,
    expiresAt: exp * 1000,
  };
}

/**
 * Creates an object that checks player tokens on your backend or your game
 * server. It accepts every sign-in method and does not need an API key. Create
 * it once when your server starts, because it keeps the public keys of Exwave
 * in memory and most checks then need no request.
 */
export function createTokenVerifier(options: TokenVerifierOptions) {
  const target =
    "publishableKey" in options
      ? decodePublishableKey(options.publishableKey)
      : { authOrigin: AUTH_ORIGIN, ...options };
  if (!target.platformId || !UUID.test(target.platformId))
    throw new TypeError(
      "createTokenVerifier: platformId must be the platform's ID, a UUID (not its slug).",
    );
  const platformId = target.platformId.toLowerCase();
  const keys = options.jwks ?? remoteKeys(target.authOrigin);
  const now = options.now ?? Date.now;

  return {
    /**
     * Checks the token and returns the player it belongs to. It throws
     * `invalid_token` when the token is not valid for your platform, and
     * `network_error` when it cannot fetch the public keys of Exwave.
     */
    async verify(token: string): Promise<PlayerIdentity> {
      if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH)
        throw invalidToken();
      let claims: PlayerAccessTokenClaims;
      try {
        const result = await jwtVerify<PlayerAccessTokenClaims>(
          token,
          (header, input) => {
            if (!header.kid) throw invalidToken();
            return keys(header, input);
          },
          {
            issuer: PAT_ISSUER,
            audience: PAT_AUDIENCE,
            algorithms: ["EdDSA"],
            requiredClaims: ["sub", "iat", "exp"],
            clockTolerance: LEEWAY_SECONDS,
            // This option also makes jose refuse tokens that were issued in the future.
            maxTokenAge: MAX_LIFETIME_SECONDS + LEEWAY_SECONDS,
            currentDate: new Date(now()),
          },
        );
        claims = result.payload;
      } catch (error) {
        if (error instanceof ExwaveAuthError) throw error;
        throw invalidToken();
      }
      const player = readPlayer(claims, platformId);
      if (!player) throw invalidToken();
      return player;
    },
  };
}

export type TokenVerifier = ReturnType<typeof createTokenVerifier>;
