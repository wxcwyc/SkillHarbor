import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import type { EncryptedSecret } from "./types";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_ERROR =
  "YOUTUBE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key";

function encryptionKey(): Buffer {
  const encoded = process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error(KEY_ERROR);
  }

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error(KEY_ERROR);
  }
  return key;
}

export function encryptSecret(plaintext: string): EncryptedSecret {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);

  return {
    version: 1,
    iv: iv.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptSecret(encrypted: EncryptedSecret): string {
  try {
    if (encrypted.version !== 1) {
      throw new Error("Unsupported encrypted secret version");
    }
    const decipher = createDecipheriv(
      ALGORITHM,
      encryptionKey(),
      Buffer.from(encrypted.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(encrypted.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new Error("Unable to decrypt secret");
  }
}
