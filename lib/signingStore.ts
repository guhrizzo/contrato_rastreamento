import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { DocumentReference } from "firebase-admin/firestore";
import { codeDigest, INVITATION_MS, sameDigest } from "./signingPolicy";
import { SigningError } from "./signingHttp";

type Challenge = { nonce: string; digest: string; attempts: number; expiresAt: number };
type Invitation = {
  name: string;
  email: string;
  contractNumber: number;
  createdAt: number;
  expiresAt: number;
  signedAt: number | null;
  acceptanceVersion: string | null;
  revokedAt: number | null;
  originalHash: string;
  signedHash: string | null;
  challenge: Challenge | null;
  pendingChallenge: Challenge | null;
  lastCodeAt: number;
  codesSent: number;
  codeRequests: number;
};

const collection = "contractSigningInvitations";
const chunkSize = 400 * 1024;
const pageSize = 30;
const codeLifeMs = 10 * 60_000;

async function invitations() {
  const { db } = await import("./firebaseAdmin");
  return { db, records: db.collection(collection) };
}

function hash(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function writePdf(
  ref: DocumentReference,
  kind: "original" | "signed",
  pdf: Uint8Array,
  write: (chunk: DocumentReference, data: { bytes: Buffer }) => void,
) {
  for (let offset = 0; offset < pdf.length; offset += chunkSize) {
    const index = offset / chunkSize;
    write(ref.collection(kind).doc(String(index).padStart(4, "0")), {
      bytes: Buffer.from(pdf.subarray(offset, offset + chunkSize)),
    });
  }
}

export async function createInvitation(data: Pick<Invitation, "name" | "email" | "contractNumber">, pdf: Uint8Array) {
  const { db, records } = await invitations();
  const id = randomBytes(32).toString("base64url");
  const ref = records.doc(id);
  const numberRef = records.doc(`number-${data.contractNumber}`);
  const createdAt = Date.now();
  const entry: Invitation = {
    ...data, createdAt, expiresAt: createdAt + INVITATION_MS, originalHash: hash(pdf),
    signedAt: null, acceptanceVersion: null, revokedAt: null, signedHash: null,
    challenge: null, pendingChallenge: null, lastCodeAt: 0, codesSent: 0, codeRequests: 0,
  };
  return db.runTransaction(async (transaction) => {
    const previousId = (await transaction.get(numberRef)).get("invitationId") as string | undefined;
    if (previousId) {
      const previous = (await transaction.get(records.doc(previousId))).data() as Invitation | undefined;
      if (previous?.originalHash === entry.originalHash && previous.name === entry.name && previous.email === entry.email) {
        return previousId;
      }
      throw new SigningError("Este número já tem um convite associado. Confira o histórico.", 409);
    }
    transaction.create(numberRef, { invitationId: id });
    transaction.create(ref, entry);
    writePdf(ref, "original", pdf, (chunk, data) => { transaction.set(chunk, data); });
    return id;
  });
}

export async function findInvitation(id: string) {
  const { records } = await invitations();
  const snapshot = await records.doc(id).get();
  return snapshot.data() as Invitation | undefined;
}

export function requireActive(invitation: Invitation | undefined, now: number): Invitation {
  if (!invitation || invitation.revokedAt || invitation.expiresAt <= now) {
    throw new SigningError("Link indisponível. Peça um novo link à Protect.", 404);
  }
  return invitation;
}

export async function listInvitations(before: string | null) {
  const { records } = await invitations();
  let query = records.orderBy("createdAt", "desc").limit(pageSize + 1);
  if (before) {
    const cursor = await records.doc(before).get();
    if (!cursor.exists) throw new SigningError("Página indisponível.", 400);
    query = query.startAfter(cursor);
  }
  const result = await query.get();
  const page = result.docs.slice(0, pageSize);
  const now = Date.now();
  return {
    items: page.map((doc) => {
      const { name, email, contractNumber, createdAt, expiresAt, signedAt, revokedAt } = doc.data() as Invitation;
      const status = revokedAt ? "revoked" : signedAt ? "signed" : expiresAt <= now ? "expired" : "pending";
      return {
        id: doc.id, name, email, contractNumber: String(contractNumber), status,
        createdAt: new Date(createdAt).toISOString(),
        expiresAt: new Date(expiresAt).toISOString(),
        signedAt: signedAt === null ? null : new Date(signedAt).toISOString(),
      };
    }),
    nextCursor: result.docs.length > pageSize ? page.at(-1)?.id ?? null : null,
  };
}

export async function revokeInvitation(id: string) {
  const { db, records } = await invitations();
  const ref = records.doc(id);
  await db.runTransaction(async (transaction) => {
    const invitation = (await transaction.get(ref)).data() as Invitation | undefined;
    if (!invitation) throw new SigningError("Convite não encontrado.", 404);
    if (!invitation.revokedAt) transaction.update(ref, { revokedAt: Date.now(), challenge: null, pendingChallenge: null });
  });
}

export async function reserveCode(id: string, secret: string) {
  const { db, records } = await invitations();
  const ref = records.doc(id);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const nonce = randomBytes(16).toString("base64url");
  return db.runTransaction(async (transaction) => {
    const now = Date.now();
    const invitation = requireActive((await transaction.get(ref)).data() as Invitation | undefined, now);
    const requests = invitation.codeRequests ?? invitation.codesSent;
    if (invitation.codesSent >= 5 || requests >= 10) {
      throw new SigningError("Limite de envios atingido. Peça um novo link à Protect.", 429);
    }
    if (now - invitation.lastCodeAt < 60_000) throw new SigningError("Aguarde um minuto para pedir outro código.", 429);
    const challenge: Challenge = {
      nonce, digest: codeDigest(id, nonce, code, secret), attempts: 0,
      expiresAt: Math.min(now + codeLifeMs, invitation.expiresAt),
    };
    transaction.update(ref, { pendingChallenge: challenge, lastCodeAt: now, codeRequests: requests + 1 });
    return { email: invitation.email, code, nonce };
  });
}

export async function activateCode(id: string, nonce: string) {
  const { db, records } = await invitations();
  const ref = records.doc(id);
  await db.runTransaction(async (transaction) => {
    const now = Date.now();
    const invitation = requireActive((await transaction.get(ref)).data() as Invitation | undefined, now);
    const challenge = invitation.pendingChallenge;
    if (!challenge || challenge.nonce !== nonce || challenge.expiresAt <= now) {
      throw new SigningError("A emissão do código não foi concluída. Solicite um novo código.", 409);
    }
    transaction.update(ref, { challenge, pendingChallenge: null, codesSent: invitation.codesSent + 1 });
  });
}

export async function verifyCode(id: string, code: string, secret: string) {
  const { db, records } = await invitations();
  const ref = records.doc(id);
  return db.runTransaction(async (transaction) => {
    const now = Date.now();
    const invitation = requireActive((await transaction.get(ref)).data() as Invitation | undefined, now);
    const challenge = invitation.challenge;
    if (!challenge || challenge.expiresAt <= now || challenge.attempts >= 5) return null;
    if (!sameDigest(challenge.digest, codeDigest(id, challenge.nonce, code, secret))) {
      transaction.update(ref, { "challenge.attempts": challenge.attempts + 1 });
      return null;
    }
    transaction.update(ref, { challenge: null });
    return invitation;
  });
}

export async function readPdf(id: string, kind: "original" | "signed", expectedHash: string) {
  const { records } = await invitations();
  const chunks = await records.doc(id).collection(kind).orderBy("__name__").get();
  const bytes = Buffer.concat(chunks.docs.map((doc) => doc.get("bytes") as Buffer));
  if (!bytes.length || hash(bytes) !== expectedHash) throw new Error("PDF integrity check failed");
  return bytes;
}

export async function completeSignature(id: string, pdf: Uint8Array, signedAt: number, sessionValid: (now: number) => boolean) {
  const { db, records } = await invitations();
  const ref = records.doc(id);
  const signedHash = hash(pdf);
  await db.runTransaction(async (transaction) => {
    const now = Date.now();
    const invitation = requireActive((await transaction.get(ref)).data() as Invitation | undefined, now);
    if (!sessionValid(now)) throw new SigningError("Confirme o código novamente.", 401);
    if (invitation.signedAt !== null) return;
    transaction.update(ref, { signedAt, signedHash, acceptanceVersion: "contract-review-v1" });
    writePdf(ref, "signed", pdf, (chunk, data) => { transaction.set(chunk, data); });
  });
}
