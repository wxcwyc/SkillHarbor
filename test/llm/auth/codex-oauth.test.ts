import { describe, expect, test } from "vitest";

import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  buildCodexOAuthAuthorizeUrl,
  createCodexOAuthPkcePair,
  parseCodexOAuthRedirect
} from "../../../src/llm/auth/codex-oauth";

describe("codex oauth pkce", () => {
  test("generates a verifier and challenge pair", () => {
    const pair = createCodexOAuthPkcePair();

    expect(pair.codeVerifier.length).toBeGreaterThan(40);
    expect(pair.codeChallenge.length).toBeGreaterThan(20);
    expect(pair.state.length).toBeGreaterThan(10);
  });

  test("builds an authorize url with pkce parameters", () => {
    const url = buildCodexOAuthAuthorizeUrl({
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      codeChallenge: "challenge123",
      state: "state123"
    });

    const parsed = new URL(url);

    expect(`${parsed.origin}${parsed.pathname}`).toBe(
      "https://auth.openai.com/oauth/authorize"
    );
    expect(parsed.searchParams.get("response_type")).toBe("code");
    expect(parsed.searchParams.get("client_id")).toBe(OPENAI_CODEX_CLIENT_ID);
    expect(parsed.searchParams.get("redirect_uri")).toBe(OPENAI_CODEX_REDIRECT_URI);
    expect(parsed.searchParams.get("scope")).toBe("openid profile email offline_access");
    expect(parsed.searchParams.get("code_challenge")).toBe("challenge123");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    expect(parsed.searchParams.get("state")).toBe("state123");
    expect(parsed.searchParams.get("codex_cli_simplified_flow")).toBe("true");
    expect(parsed.searchParams.get("originator")).toBe("pi");
  });

  test("parses a pasted redirect url into code and state", () => {
    const parsed = parseCodexOAuthRedirect(
      "http://localhost:1455/auth/callback?code=abc123&state=state123"
    );

    expect(parsed).toEqual({
      code: "abc123",
      state: "state123"
    });
  });

  test("rejects redirect urls without code or state", () => {
    expect(() =>
      parseCodexOAuthRedirect("http://localhost:1455/auth/callback?code=abc123")
    ).toThrow(/state/i);
  });
});
