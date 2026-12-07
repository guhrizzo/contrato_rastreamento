import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts } from "pdf-lib";
import ts from "typescript";

const moduleUrl = new URL("../lib/signingPdf.ts", import.meta.url);
const load = createRequire(moduleUrl);
const loadPng = createRequire(load.resolve("pdf-lib/cjs/utils/png"));
const pngModule = loadPng("@pdf-lib/upng");
const png = pngModule.default ?? pngModule;
const signingPdf = {};
class SigningError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
const source = ts.transpileModule(readFileSync(moduleUrl, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("require", "exports", source)((moduleName) => {
  if (moduleName === "server-only") return {};
  if (moduleName === "./signingHttp") return { SigningError };
  if (moduleName === "./signingPolicy" || moduleName === "./signaturePlacement") return load(moduleName + ".ts");
  return load(moduleName);
}, signingPdf);

function makeSignature() {
  const rgba = new Uint8Array(48 * 24 * 4);
  for (let column = 2; column < 46; column++) {
    const row = Math.round(12 + 7 * Math.sin(column * 0.22));
    for (const line of [row, row + 1]) rgba[(line * 48 + column) * 4 + 3] = 255;
  }
  return "data:image/png;base64," + Buffer.from(png.encode([rgba.buffer], 48, 24, 0)).toString("base64");
}

function pageOperations(pdf, pageIndex) {
  const contents = pdf.getPage(pageIndex).node.lookup(PDFName.of("Contents"), PDFArray);
  return contents?.asArray().map(ref => {
    const stream = pdf.context.lookup(ref, PDFRawStream);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii");
  }).join("\n") ?? "";
}

test("carimba a assinatura no campo da página correta e mantém o comprovante", async () => {
  const original = await PDFDocument.create();
  const font = await original.embedFont(StandardFonts.Helvetica);
  original.addPage([600, 800]).drawText("Contrato de teste", { x: 60, y: 720, font, size: 18 });
  const contractPage = original.addPage([600, 800]);
  contractPage.drawLine({ start: { x: 60, y: 150 }, end: { x: 300, y: 150 }, thickness: 1 });
  contractPage.drawText("Cliente fictício", { x: 60, y: 130, font, size: 12 });
  const sourceBytes = await original.save();
  const info = { name: "Cliente fictício", email: "teste@example.invalid", contractNumber: 2500, originalHash: "d".repeat(64), signedAt: 3000 };
  const signature = makeSignature();
  const placement = { pageIndex: 1, x: 0.1, y: 0.2, width: 0.4, height: 0.05 };
  const output = await signingPdf.signContractPdf(sourceBytes, signature, { ...info, signaturePlacement: placement });
  const signed = await PDFDocument.load(output);

  assert.equal(signed.getPageCount(), 3);
  assert.doesNotMatch(pageOperations(signed, 0), /\/Image\S+ Do/);
  assert.match(pageOperations(signed, 1), /1 0 0 1 140 160 cm[\s\S]*80 0 0 40 0 0 cm[\s\S]*\/Image\S+ Do/);
  assert.match(pageOperations(signed, 2), /\/Image\S+ Do/);
  if (process.env.SIGNING_TEST_PDF) writeFileSync(process.env.SIGNING_TEST_PDF, output);

  const legacy = await PDFDocument.load(await signingPdf.signContractPdf(sourceBytes, signature, info));
  assert.doesNotMatch(pageOperations(legacy, 1), /\/Image\S+ Do/);
  assert.match(pageOperations(legacy, 2), /\/Image\S+ Do/);
  await assert.rejects(signingPdf.signContractPdf(sourceBytes, signature, {
    ...info, signaturePlacement: { ...placement, pageIndex: 2 },
  }), { status: 400 });
  await assert.rejects(signingPdf.signContractPdf(sourceBytes, signature, {
    ...info, signaturePlacement: { ...placement, x: 0.9 },
  }), { status: 400 });
});
