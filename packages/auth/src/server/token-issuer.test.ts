import { describe, expect, test } from "bun:test";
import { createPlayerTokens, createTokenIssuer } from "./token-issuer";

const calls: { url: string; init: RequestInit }[] = [];

function tokens(answer: () => Response, platform = "my-game") {
  calls.length = 0;
  return createTokenIssuer({
    apiKey: "exn_test",
    platform,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return answer();
    }) as unknown as typeof fetch,
  });
}

describe("createTokenIssuer", () => {
  test("asks for a trusted token with the API key", async () => {
    const result = await tokens(() =>
      Response.json({
        access_token: "a.b.c",
        token_type: "Bearer",
        expires_in: 900,
      }),
    ).issueTrusted("player 42");
    expect(result).toEqual({ accessToken: "a.b.c", expiresIn: 900 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.exwave.net/v1/platforms/my-game/player-access-tokens/trusted",
    );
    expect(calls[0]?.init).toMatchObject({
      method: "POST",
      headers: { authorization: "Bearer exn_test" },
      body: '{"player_id":"player 42"}',
    });
  });

  test("passes on the API's code, message and request ID", async () => {
    const error = await tokens(() =>
      Response.json(
        {
          error: {
            code: "permission_denied",
            message: "The key lacks player:auth.",
            request_id: "req_1",
          },
        },
        { status: 403 },
      ),
    )
      .issueTrusted("a")
      .catch((e) => e);
    expect(error).toMatchObject({
      name: "ExwaveAuthError",
      code: "permission_denied",
      status: 403,
      message: "The key lacks player:auth.",
      requestId: "req_1",
    });
  });

  test("reads Retry-After, and answers that aren't JSON", async () => {
    const error = await tokens(
      () =>
        new Response("<html>", {
          status: 503,
          headers: { "retry-after": "7" },
        }),
    )
      .issueTrusted("a")
      .catch((e) => e);
    expect(error).toMatchObject({ code: "unavailable", retryAfter: 7 });
  });

  test("a success without a token is an invalid response", async () => {
    const error = await tokens(() => Response.json({}))
      .issueTrusted("a")
      .catch((e) => e);
    expect(error.code).toBe("invalid_response");
  });

  test("no answer is a network error", async () => {
    const error = await tokens(() => {
      throw new TypeError("fetch failed");
    })
      .issueTrusted("a")
      .catch((e) => e);
    expect(error).toMatchObject({ code: "network_error", status: 0 });
  });

  test("says which setting is missing", () => {
    const missing = { apiKey: undefined, platform: "my-game" };
    expect(() => createTokenIssuer(missing)).toThrow("apiKey");
    expect(() =>
      createTokenIssuer({ apiKey: "exn_test", platform: "" }),
    ).toThrow("platform");
  });

  test("still works under its old name", () => {
    expect(createPlayerTokens).toBe(createTokenIssuer);
  });
});
