import { ExwaveAuthError } from "../errors";

const API_URL = "https://api.exwave.net";
const TIMEOUT_MS = 10_000;

export interface TokenIssuerOptions {
  /**
   * An organization API key with the `player:auth` permission, which Nexus
   * shows as **Auth** on the **Player** row. Keep it on your server, because
   * anyone who has it can sign in as any player.
   */
  apiKey: string | undefined;
  /** The ID or the slug of your platform. */
  platform: string | undefined;
  /** The address of the Exwave API. You only need to set it in tests. */
  apiUrl?: string;
  fetch?: typeof fetch;
}

export interface PlayerToken {
  /** The player access token, which your server sends to the game. */
  accessToken: string;
  /**
   * The number of seconds before the token expires. It is at most 900, and
   * less when the API key itself expires sooner.
   */
  expiresIn: number;
}

type ErrorBody = {
  error?: { code?: unknown; message?: unknown; request_id?: unknown };
};

const text = (value: unknown) =>
  typeof value === "string" && value ? value : undefined;

function toError(response: Response, body: ErrorBody | null) {
  const error = body?.error;
  return new ExwaveAuthError(
    text(error?.code) ??
      (response.status === 401 ? "unauthorized" : "unavailable"),
    response.status,
    Number(response.headers.get("retry-after")) || undefined,
    undefined,
    {
      message: text(error?.message),
      requestId:
        text(error?.request_id) ??
        response.headers.get("x-request-id") ??
        undefined,
    },
  );
}

/**
 * Creates an object that asks Exwave for player tokens, using your API key.
 * Creating it sends nothing to Exwave, so you can do it once when your server
 * starts and then call `issueTrusted` each time a player signs in.
 */
export function createTokenIssuer(options: TokenIssuerOptions) {
  const { apiKey, platform, apiUrl = API_URL } = options;
  if (!apiKey) throw new TypeError("createTokenIssuer: apiKey is missing.");
  if (!platform) throw new TypeError("createTokenIssuer: platform is missing.");
  const url = `${apiUrl.replace(/\/$/, "")}/v1/platforms/${encodeURIComponent(platform)}/player-access-tokens/trusted`;

  return {
    /**
     * Asks Exwave for a token for one of your players. Exwave does not check
     * who the player is, so your server must do that before it calls this.
     * The player ID is your own and can have 1 to 256 characters.
     */
    async issueTrusted(playerId: string): Promise<PlayerToken> {
      let response: Response;
      try {
        response = await (options.fetch ?? fetch)(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${apiKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ player_id: playerId }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new ExwaveAuthError("network_error");
      }
      const body = await response.json().catch(() => null);
      if (!response.ok) throw toError(response, body);
      if (
        typeof body?.access_token !== "string" ||
        typeof body.expires_in !== "number"
      )
        throw new ExwaveAuthError("invalid_response", response.status);
      return { accessToken: body.access_token, expiresIn: body.expires_in };
    },
  };
}

export type TokenIssuer = ReturnType<typeof createTokenIssuer>;

/** @deprecated This function is now called `createTokenIssuer`. */
export const createPlayerTokens = createTokenIssuer;
/** @deprecated This type is now called `TokenIssuer`. */
export type PlayerTokens = TokenIssuer;
/** @deprecated This type is now called `TokenIssuerOptions`. */
export type PlayerTokensOptions = TokenIssuerOptions;
