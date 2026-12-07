import "server-only";
import { NextRequest, NextResponse } from "next/server";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

export class SigningError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function reply(payload: object, status = 200) {
  return NextResponse.json(payload, { status, headers });
}

export function fail(error: unknown) {
  if (error instanceof SigningError) return reply({ error: error.message }, error.status);
  console.error("Falha no fluxo de assinatura", error instanceof Error ? error.name : "UnexpectedError");
  return reply({ error: "Não foi possível concluir a operação. Tente novamente." }, 500);
}

export function signingSecret() {
  const secret = process.env.CONTRACT_SIGNING_SECRET;
  if (!secret || secret.length < 43 || secret === process.env.CONTRACT_ACCESS_PASSWORD) {
    throw new SigningError("Assinatura remota indisponível.", 503);
  }
  return secret;
}

export function requireSameOrigin(request: NextRequest) {
  const host = request.headers.get("host");
  const protocol = request.nextUrl.protocol;
  if (!host || request.headers.get("origin") !== `${protocol}//${host.toLowerCase()}`) {
    throw new SigningError("Origem da solicitação inválida.", 403);
  }
}

export async function boundedBody(request: NextRequest, limit: number, tooLarge: string) {
  if (Number(request.headers.get("content-length")) > limit) throw new SigningError(tooLarge, 413);
  const reader = request.body?.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  if (reader) {
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.byteLength;
        if (length > limit) {
          await reader.cancel().catch(() => undefined);
          throw new SigningError(tooLarge, 413);
        }
        parts.push(Uint8Array.from(chunk.value));
      }
    } finally {
      reader.releaseLock();
    }
  }
  return new Response(new Blob(parts), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } });
}

export function pdfReply(bytes: Uint8Array, contractNumber: number, signed: boolean) {
  const filename = `contrato-${contractNumber}${signed ? "-assinado" : ""}.pdf`;
  return new NextResponse(Uint8Array.from(bytes), {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": `${signed ? "attachment" : "inline"}; filename="${filename}"`,
    },
  });
}
