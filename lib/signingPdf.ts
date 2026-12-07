import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { PNG } from "pdf-lib/cjs/utils/png";
import { SigningError } from "./signingHttp";
import { SIGNATURE_MAX_CHARS } from "./signingPolicy";

export async function loadContractPdf(bytes: Uint8Array) {
  try {
    if (Buffer.from(bytes.subarray(0, 5)).toString() !== "%PDF-") throw new Error();
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    if (pdf.getPageCount() < 1 || pdf.getPageCount() > 30) throw new Error();
    return pdf;
  } catch {
    throw new SigningError("O PDF do contrato é inválido ou tem mais de 30 páginas.", 400);
  }
}

export async function signContractPdf(
  original: Uint8Array,
  signature: string,
  info: { name: string; email: string; contractNumber: number; originalHash: string; signedAt: number },
) {
  const pdf = await loadContractPdf(original);
  const encoded = signature.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/)?.[1];
  if (!encoded || signature.length > SIGNATURE_MAX_CHARS) throw new SigningError("Assinatura inválida.", 400);
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 33 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
      bytes.toString("ascii", 12, 16) !== "IHDR" || bytes.readUInt32BE(16) < 1 ||
      bytes.readUInt32BE(20) < 1 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 4_000_000) {
    throw new SigningError("Assinatura inválida.", 400);
  }
  try {
    const { rgbChannel, alphaChannel } = PNG.load(bytes);
    let ink = 0;
    let background = 0;
    for (let offset = 0; offset < rgbChannel.length; offset += 3) {
      const opaque = !alphaChannel || alphaChannel[offset / 3] >= 32;
      if (opaque && Math.min(rgbChannel[offset], rgbChannel[offset + 1], rgbChannel[offset + 2]) < 200) ink++;
      else background++;
      if (ink >= 4 && background >= 4) break;
    }
    if (ink < 4 || background < 4) throw new Error();
  } catch {
    throw new SigningError("Desenhe uma assinatura visível antes de continuar.", 400);
  }
  const image = await pdf.embedPng(bytes).catch(() => {
    throw new SigningError("Assinatura inválida.", 400);
  });
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const color = rgb(0.12, 0.12, 0.12);
  const safe = (value: string) => value.normalize("NFKD").replace(/[^\x20-\x7E]/g, "");
  page.drawText("Registro de assinatura do contratante", { x: 44, y: 774, size: 20, font: bold, color });
  const rows = [
    `Contrato: ${info.contractNumber}`,
    `Contratante: ${safe(info.name)}`,
    `E-mail confirmado: ${safe(info.email)}`,
    "Aceite: o contratante confirmou que leu e aceita o contrato.",
    `Data de assinatura (UTC): ${new Date(info.signedAt).toISOString()}`,
    "SHA-256 do PDF apresentado para assinatura:",
    info.originalHash,
  ];
  let top = 733;
  for (const row of rows) {
    page.drawText(row, { x: 44, y: top, maxWidth: 507, lineHeight: 15, size: 11, font, color });
    top -= Math.max(1, Math.ceil(font.widthOfTextAtSize(row, 11) / 460)) * 15 + 8;
  }
  const dimensions = image.scaleToFit(380, 130);
  page.drawImage(image, { x: 44, y: top - dimensions.height - 15, ...dimensions });
  return pdf.save();
}
