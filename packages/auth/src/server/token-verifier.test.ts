import { describe, expect, test } from "bun:test";
import { createLocalJWKSet, type JSONWebKeySet } from "jose";
import { ExwaveAuthError } from "../errors";
import { encodePublishableKey } from "../publishable-key";
// Copied from exwave-api (sdk/fixtures/tokens.json): every Exwave SDK agrees on it.
import fixtures from "./fixtures/tokens.json";
import { createTokenVerifier } from "./token-verifier";

const jwks = createLocalJWKSet(fixtures.jwks as JSONWebKeySet);
const now = () => fixtures.now * 1000;
const verifier = createTokenVerifier({
  platformId: fixtures.platform_id,
  jwks,
  now,
});
const trusted = fixtures.cases.find((c) =>
  c.name.startsWith("trusted player"),
) as (typeof fixtures.cases)[number];

describe("createTokenVerifier", () => {
  for (const { name, token, expect: expected } of fixtures.cases)
    test(`${expected.valid ? "accepts" : "refuses"}: ${name}`, async () => {
      const result = await verifier.verify(token).catch((error) => error);
      if (!expected.valid || !expected.player) {
        expect(result).toBeInstanceOf(ExwaveAuthError);
        expect(result).toMatchObject({ code: "invalid_token", status: 401 });
        return;
      }
      const { player } = expected;
      expect(result).toEqual({
        id: player.id,
        key: player.key,
        method: player.method,
        playerId: player.key.slice(player.method.length + 1),
        platformId: player.platform_id,
        organizationId: player.organization_id,
        expiresAt: player.expires_at * 1000,
      });
    });

  test("takes a publishable key too", async () => {
    const publishableKey = encodePublishableKey({
      authOrigin: "https://auth.example.test",
      platformId: fixtures.platform_id,
    });
    const player = await createTokenVerifier({
      publishableKey,
      jwks,
      now,
    }).verify(trusted.token);
    expect(player.method).toBe("trusted");
  });

  test("a slug is refused up front, with the reason", () => {
    expect(() => createTokenVerifier({ platformId: "my-game" })).toThrow(
      "not its slug",
    );
    expect(() => createTokenVerifier({ platformId: undefined })).toThrow(
      "platformId",
    );
  });

  test("unreachable keys aren't blamed on the token", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () => new Response("down", { status: 503 }),
    });
    const offline = createTokenVerifier({
      platformId: fixtures.platform_id,
      authOrigin: server.url.origin,
      now,
    });
    const error = await offline.verify(trusted.token).catch((e) => e);
    expect(error.code).toBe("network_error");
    server.stop(true);
  });
});
