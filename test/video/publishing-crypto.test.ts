import { randomBytes } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import {
  decryptSecret,
  encryptSecret,
} from "../../src/video/publishing/crypto";

const originalKey = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;

afterEach(() => {
  if (originalKey === undefined) {
    delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
  } else {
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = originalKey;
  }
});

describe("publishing secret encryption", () => {
  it("encrypts and decrypts a refresh token", () => {
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    const encrypted = encryptSecret("refresh-token-value");

    expect(decryptSecret(encrypted)).toBe("refresh-token-value");
    expect(Object.keys(encrypted).sort()).toEqual([
      "ciphertext",
      "iv",
      "tag",
      "version",
    ]);
    expect(encrypted.version).toBe(1);
    expect(Buffer.from(encrypted.iv, "base64")).toHaveLength(12);
  });

  it("uses a random IV for every encryption", () => {
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    const first = encryptSecret("same-token");
    const second = encryptSecret("same-token");

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it.each(["iv", "ciphertext", "tag"] as const)(
    "rejects tampered %s without exposing plaintext",
    (field) => {
      process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
      const plaintext = "do-not-leak-this-token";
      const encrypted = encryptSecret(plaintext);
      const tampered = {
        ...encrypted,
        [field]: `${encrypted[field].slice(0, -2)}AA`,
      };

      expect(() => decryptSecret(tampered)).toThrow("Unable to decrypt secret");
      try {
        decryptSecret(tampered);
      } catch (error) {
        expect(String(error)).not.toContain(plaintext);
      }
    },
  );

  it.each([undefined, "", "not-base64", randomBytes(31).toString("base64")])(
    "fails closed for a missing or malformed key",
    (key) => {
      if (key === undefined) {
        delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
      } else {
        process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = key;
      }

      expect(() => encryptSecret("secret")).toThrow(
        "YOUTUBE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key",
      );
    },
  );
});
