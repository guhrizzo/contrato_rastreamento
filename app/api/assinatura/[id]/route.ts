import { NextRequest } from "next/server";
import { Resend } from "resend";
import { boundedBody, fail, pdfReply, reply, requireSameOrigin, signingSecret, SigningError } from "@/lib/signingHttp";
import { signContractPdf } from "@/lib/signingPdf";
import {
  createSigningSession, INVITATION_ID, readSigningSession, SIGNATURE_MAX_CHARS,
  SIGNING_SESSION_COOKIE, SIGNING_SESSION_MS,
} from "@/lib/signingPolicy";
import { activateCode, completeSignature, findInvitation, readPdf, requireActive, reserveCode, verifyCode } from "@/lib/signingStore";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

async function invitationId(context: Context) {
  const { id } = await context.params;
  if (!INVITATION_ID.test(id)) throw new SigningError("Link indisponível. Peça um novo link à Protect.", 404);
  return id;
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const id = await invitationId(context);
    const secret = signingSecret();
    const invitation = requireActive(await findInvitation(id), Date.now());
    const token = request.cookies.get(SIGNING_SESSION_COOKIE)?.value;
    const verified = readSigningSession(token, id, Date.now(), secret);
    const document = request.nextUrl.searchParams.get("document");
    if (document !== null) {
      if (!verified) throw new SigningError("Confirme o código para acessar o contrato.", 401);
      if (document === "original") {
        const bytes = await readPdf(id, "original", invitation.originalHash);
        requireActive(await findInvitation(id), Date.now());
        if (!readSigningSession(token, id, Date.now(), secret)) throw new SigningError("Confirme o código novamente.", 401);
        return pdfReply(bytes, invitation.contractNumber, false);
      }
      if (document === "signed" && invitation.signedHash) {
        const bytes = await readPdf(id, "signed", invitation.signedHash);
        requireActive(await findInvitation(id), Date.now());
        if (!readSigningSession(token, id, Date.now(), secret)) throw new SigningError("Confirme o código novamente.", 401);
        return pdfReply(bytes, invitation.contractNumber, true);
      }
      throw new SigningError("Documento indisponível.", 404);
    }
    return reply({ stage: verified ? (invitation.signedAt ? "signed" : "ready") : "verify" });
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const id = await invitationId(context);
    requireSameOrigin(request);
    const secret = signingSecret();
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      throw new SigningError("Solicitação inválida.", 400);
    }
    const body = await boundedBody(request, SIGNATURE_MAX_CHARS + 1000, "Assinatura muito grande.");
    let payload: { action?: unknown; code?: unknown; signature?: unknown; accepted?: unknown };
    try {
      payload = await body.json();
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error();
    } catch {
      throw new SigningError("Solicitação inválida.", 400);
    }

    if (payload.action === "request-code") {
      if (!process.env.RESEND_API_KEY) throw new SigningError("Envio de código indisponível.", 503);
      const { code, email, nonce } = await reserveCode(id, secret);
      const resend = new Resend(process.env.RESEND_API_KEY);
      const delivery = await resend.emails.send({
        from: process.env.CONTRACT_SIGNING_FROM_EMAIL || "Protect Rastreamento <noreply@clube.gustavorizzo.net.br>",
        to: email,
        subject: "Código de acesso ao seu contrato Protect",
        text: `Seu código de acesso é ${code}. Ele vence em até 10 minutos. Digite-o na página do link recebido da Protect. Se você não solicitou o código, pode ignorar este e-mail.`,
      });
      if (delivery.error) throw new SigningError("O código não pôde ser enviado. Aguarde um minuto e tente novamente.", 502);
      await activateCode(id, nonce);
      return reply({ stage: "verify" });
    }

    if (payload.action === "verify") {
      if (typeof payload.code !== "string" || !/^\d{6}$/.test(payload.code)) {
        throw new SigningError("Digite os seis dígitos do código.", 400);
      }
      const invitation = await verifyCode(id, payload.code, secret);
      if (!invitation) throw new SigningError("Código inválido ou vencido. Se necessário, peça um novo.", 401);
      const expiresAt = Math.min(Date.now() + SIGNING_SESSION_MS, invitation.expiresAt);
      const response = reply({ stage: invitation.signedAt ? "signed" : "ready" });
      response.cookies.set(SIGNING_SESSION_COOKIE, createSigningSession(id, expiresAt, secret), {
        path: `/api/assinatura/${id}`,
        expires: new Date(expiresAt),
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
      });
      return response;
    }

    if (payload.action === "sign") {
      const token = request.cookies.get(SIGNING_SESSION_COOKIE)?.value;
      const verified = (now: number) => readSigningSession(token, id, now, secret);
      if (!verified(Date.now())) throw new SigningError("Confirme o código para assinar o contrato.", 401);
      const signedAt = Date.now();
      const invitation = requireActive(await findInvitation(id), signedAt);
      if (invitation.signedAt) return reply({ stage: "signed" });
      if (payload.accepted !== true) throw new SigningError("Confirme que leu e aceita o contrato.", 400);
      if (typeof payload.signature !== "string" || payload.signature.length > SIGNATURE_MAX_CHARS) {
        throw new SigningError("Desenhe a assinatura para continuar.", 400);
      }
      const original = await readPdf(id, "original", invitation.originalHash);
      const pdf = await signContractPdf(original, payload.signature, { ...invitation, signedAt });
      await completeSignature(id, pdf, signedAt, verified);
      return reply({ stage: "signed" });
    }
    throw new SigningError("Solicitação inválida.", 400);
  } catch (error) {
    return fail(error);
  }
}
