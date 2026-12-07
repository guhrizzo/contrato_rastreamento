import { NextRequest } from "next/server";
import { hasContractAccess } from "@/lib/contractAccess";
import { fail, pdfReply, reply, requireSameOrigin, SigningError } from "@/lib/signingHttp";
import { INVITATION_ID } from "@/lib/signingPolicy";
import { findInvitation, readPdf, revokeInvitation } from "@/lib/signingStore";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: Context) {
  if (!(await hasContractAccess())) return reply({ error: "Entre no sistema para continuar." }, 401);
  try {
    const { id } = await context.params;
    if (!INVITATION_ID.test(id)) throw new SigningError("Convite não encontrado.", 404);
    const invitation = await findInvitation(id);
    if (!invitation?.signedHash) throw new SigningError("PDF assinado indisponível.", 404);
    return pdfReply(await readPdf(id, "signed", invitation.signedHash), invitation.contractNumber, true);
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: NextRequest, context: Context) {
  if (!(await hasContractAccess())) return reply({ error: "Entre no sistema para continuar." }, 401);
  try {
    requireSameOrigin(request);
    const { id } = await context.params;
    if (!INVITATION_ID.test(id)) throw new SigningError("Convite não encontrado.", 404);
    await revokeInvitation(id);
    return reply({ ok: true });
  } catch (error) {
    return fail(error);
  }
}
