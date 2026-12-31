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
      /** The platform's ID, a UUID (not its slug). */
      platformId: string | undefined;
      /** The Auth service; Exwave's by default. */
      authOrigin?: string;
    }
  | { publishableKey: string }
) & {
  /** @internal */
  jwks?: JWTVerifyGetKey;
  /** @internal */
  now?: () => number;
};

/** A player whose token checked out. */
export interface PlayerIdentity {
  /** The token's subject, `<method>:<platform id>:<encoded player ID>`. */
  id: string;
  /** `<method>:<player ID>`, unique in the platform: save players under it. */
  key: string;
  /** How the player signed in: `trusted` (your backend), `managed`, `steam`, `eos`… */
  method: string;
  /** The ID within the method: for `trusted`, the one your backend passed. */
  playerId: string;
  platformId: string;
  organizationId: string;
  /** When the token expires, in milliseconds since the epoch. */
  expiresAt: number;
}

const invalidToken = () => new ExwaveAuthError("invalid_token", 401);

/** Exwave's public keys. Failing to fetch them says nothing about the token. */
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
 * Checks player access tokens on a backend or a game server, whatever way the
 * player signed in. Needs no API key. Make one and keep it: it caches Exwave's
 * public keys, so most checks make no request.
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
     * The player the token names. Throws `invalid_token` when it isn't valid
     * for this platform, and `network_error` when Exwave's keys can't be read.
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
            // Also makes jose refuse tokens issued in the future.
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
