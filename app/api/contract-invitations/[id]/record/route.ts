import { NextRequest } from "next/server";
import { hasContractAccess } from "@/lib/contractAccess";
import { fail, reply, requireSameOrigin, SigningError } from "@/lib/signingHttp";
import { INVITATION_ID } from "@/lib/signingPolicy";
import { deleteInvitation } from "@/lib/signingStore";

export const runtime = "nodejs";

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!(await hasContractAccess())) return reply({ error: "Entre no sistema para continuar." }, 401);
  try {
    requireSameOrigin(request);
    const { id } = await context.params;
    if (!INVITATION_ID.test(id)) throw new SigningError("Convite não encontrado.", 404);
    return reply({ ok: true, ...(await deleteInvitation(id)) });
  } catch (error) {
    return fail(error);
  }
}
