import { ExwaveAuthError } from "../errors";

const API_URL = "https://api.exwave.net";
const TIMEOUT_MS = 10_000;

export interface PlayerTokensOptions {
  /**
   * An organization API key with **Auth** on the **Player** row
   * (`player:auth`). A secret: never put it in a game or a web page.
   */
  apiKey: string | undefined;
  /** The platform's ID or slug. */
  platform: string | undefined;
  /** The developer API; Exwave's by default. */
  apiUrl?: string;
  fetch?: typeof fetch;
}

export interface PlayerToken {
  /** The player access token (PAT): send it to the game. */
  accessToken: string;
  /** Seconds until it expires: 900 at most, and never past the API key's expiry. */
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

/** Issues player access tokens from your own backend, for players it signed in. */
export function createPlayerTokens(options: PlayerTokensOptions) {
  const { apiKey, platform, apiUrl = API_URL } = options;
  if (!apiKey) throw new TypeError("createPlayerTokens: apiKey is missing.");
  if (!platform)
    throw new TypeError("createPlayerTokens: platform is missing.");
  const url = `${apiUrl.replace(/\/$/, "")}/v1/platforms/${encodeURIComponent(platform)}/player-access-tokens/trusted`;

  return {
    /**
     * A token for a player your backend vouches for. Check who they are
     * first: Exwave trusts the ID you pass (1 to 256 characters).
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

export type PlayerTokens = ReturnType<typeof createPlayerTokens>;
