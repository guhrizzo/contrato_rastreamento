import { createHmac, timingSafeEqual } from "node:crypto";

export const SIGNING_SESSION_COOKIE = "protect_signing_session";
export const SIGNING_SESSION_MS = 20 * 60_000;
export const INVITATION_MS = 7 * 24 * 60 * 60_000;
export const MAX_PDF_BYTES = 3 * 1024 * 1024;
export const SIGNATURE_MAX_CHARS = 550_000;
export const INVITATION_ID = /^[A-Za-z0-9_-]{43}$/;

export function sameDigest(first: string, second: string): boolean {
  const firstBytes = Buffer.from(first);
  const secondBytes = Buffer.from(second);
  return firstBytes.length === secondBytes.length && timingSafeEqual(firstBytes, secondBytes);
}

export function codeDigest(id: string, nonce: string, code: string, secret: string): string {
  return createHmac("sha256", secret).update(`signing:code:v1:${id}:${nonce}:${code}`).digest("base64url");
}

export function createSigningSession(id: string, expiresAt: number, secret: string): string {
  const digest = createHmac("sha256", secret).update(`signing:session:v1:${id}:${expiresAt}`).digest("base64url");
  return `${expiresAt}.${digest}`;
}

export function readSigningSession(token: string | undefined, id: string, now: number, secret: string): boolean {
  const match = token?.match(/^(\d{1,15})\.[A-Za-z0-9_-]{43}$/);
  if (!match || !token) return false;
  const expiresAt = Number(match[1]);
  return expiresAt > now && expiresAt <= now + SIGNING_SESSION_MS &&
    sameDigest(token, createSigningSession(id, expiresAt, secret));
}
