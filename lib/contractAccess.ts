import "server-only";
import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const CONTRACT_SESSION_COOKIE = "protect_contract_session";
export const CONTRACT_SESSION_SECONDS = 8 * 60 * 60;

let sessionSigningKey: { password: string; key: Buffer } | undefined;

function getAccessPassword(): string | null {
  const password = process.env.CONTRACT_ACCESS_PASSWORD;
  return password && password.length >= 16 && password.length <= 512 ? password : null;
}

export function isContractAccessConfigured(): boolean {
  return getAccessPassword() !== null;
}

function digest(text: string) {
  return createHash("sha256").update(text).digest();
}

function signExpiry(expires: string, password: string): string {
  if (sessionSigningKey?.password !== password) {
    sessionSigningKey = {
      password,
      key: scryptSync(password, "protect-rastreamento:contract-session:v1", 32),
    };
  }

  return createHmac("sha256", sessionSigningKey.key).update(expires).digest("base64url");
}

export function authenticateContractPassword(password: FormDataEntryValue | null): string | null {
  const accessPassword = getAccessPassword();
  if (!accessPassword || typeof password !== "string" || password.length > 512 ||
      !timingSafeEqual(digest(password), digest(accessPassword))) return null;

  const expires = String(Math.floor(Date.now() / 1000) + CONTRACT_SESSION_SECONDS);
  return `${expires}.${signExpiry(expires, accessPassword)}`;
}

export async function hasContractAccess(): Promise<boolean> {
  const accessPassword = getAccessPassword();
  if (!accessPassword) return false;

  const token = (await cookies()).get(CONTRACT_SESSION_COOKIE)?.value;
  const match = token?.match(/^(\d{1,12})\.([A-Za-z0-9_-]{43})$/);
  if (!match) return false;

  const [, expires, signature] = match;
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return false;

  return timingSafeEqual(Buffer.from(signature), Buffer.from(signExpiry(expires, accessPassword)));
}
