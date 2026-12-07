import { NextRequest } from "next/server";
import { hasContractAccess } from "@/lib/contractAccess";
import { boundedBody, fail, reply, requireSameOrigin, signingSecret, SigningError } from "@/lib/signingHttp";
import { INVITATION_ID, MAX_PDF_BYTES } from "@/lib/signingPolicy";
import { loadContractPdf, validateSignaturePlacement } from "@/lib/signingPdf";
import { createInvitation, listInvitations } from "@/lib/signingStore";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  if (!(await hasContractAccess())) return reply({ error: "Entre no sistema para continuar." }, 401);
  try {
    const before = request.nextUrl.searchParams.get("before");
    const view = request.nextUrl.searchParams.get("view") ?? "history";
    if (before !== null && !INVITATION_ID.test(before)) throw new SigningError("Página inválida.", 400);
    if (view !== "history" && view !== "archived") throw new SigningError("Histórico inválido.", 400);
    return reply(await listInvitations(before, view));
  } catch (error) {
    return fail(error);
  }
}

export async function POST(request: NextRequest) {
  if (!(await hasContractAccess())) return reply({ error: "Entre no sistema para continuar." }, 401);
  try {
    requireSameOrigin(request);
    signingSecret();
    if (!process.env.RESEND_API_KEY) throw new SigningError("Envio de código indisponível.", 503);
    const body = await boundedBody(request, MAX_PDF_BYTES + 24_000, "O PDF pode ter no máximo 3 MB.");
    const form = await body.formData().catch(() => null);
    const file = form?.get("pdf");
    const emailEntry = form?.get("email");
    const nameEntry = form?.get("name");
    const numberEntry = form?.get("contractNumber");
    const email = typeof emailEntry === "string" ? emailEntry.trim() : "";
    const name = typeof nameEntry === "string" ? nameEntry.trim() : "";
    const contractNumber = typeof numberEntry === "string" && /^\d{1,9}$/.test(numberEntry) ? Number(numberEntry) : 0;
    if (!(file instanceof File) || !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !name || name.length > 140 || /[\u0000-\u001f\u007f]/.test(name) || !contractNumber) {
      throw new SigningError("Informe o contrato, o nome e o e-mail do cliente.", 400);
    }
    if (file.size > MAX_PDF_BYTES) throw new SigningError("O PDF pode ter no máximo 3 MB.", 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await loadContractPdf(bytes);
    const placementEntry = form?.get("signaturePlacement");
    let placementData: unknown;
    if (placementEntry !== null && placementEntry !== undefined) {
      if (typeof placementEntry !== "string" || placementEntry.length > 1_000) {
        throw new SigningError("Campo de assinatura inválido.", 400);
      }
      try {
        placementData = JSON.parse(placementEntry);
      } catch {
        throw new SigningError("Campo de assinatura inválido.", 400);
      }
    }
    const signaturePlacement = placementData === undefined ? undefined : validateSignaturePlacement(placementData, pdf);
    const id = await createInvitation({ email, name, contractNumber, ...(signaturePlacement && { signaturePlacement }) }, bytes);
    return reply({ id }, 201);
  } catch (error) {
    return fail(error);
  }
}
