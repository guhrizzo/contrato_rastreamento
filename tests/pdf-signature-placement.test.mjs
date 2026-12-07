import assert from "node:assert/strict";
import test from "node:test";
import * as pdfUtils from "../lib/pdfUtils.ts";

const slot = { left: 600, top: 1386, right: 1000, bottom: 1440, blockTop: 1380.5, blockBottom: 1446.5 };

function exportPages(t, height, signatureSlot, safeOffsets = []) {
  const images = [];
  const crops = [];
  let pageIndex = 0;
  const canvas = { width: 1000, height, toDataURL: () => "jpeg" };
  const pdf = {
    addPage() { pageIndex++; },
    addImage(_image, _format, x, y, width, height) {
      images.push({ pageIndex, x, y, width, height });
    },
  };
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        drawImage(_canvas, _x, sourceY, _width, cropHeight) {
          crops.push([sourceY, cropHeight]);
        },
      }),
      toDataURL: canvas.toDataURL,
    }),
  };
  t.after(() => { globalThis.document = previousDocument; });

  const placement = pdfUtils.sliceCanvasToPdfPages(pdf, canvas, 200, 282, safeOffsets, undefined, signatureSlot);
  return { placement, images, crops };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `Esperado ${expected}, recebido ${actual}`);
}

test("antecipa o corte para manter o bloco de assinatura inteiro na página seguinte", (t) => {
  const { placement, images, crops } = exportPages(t, 1800, slot);
  assert.deepEqual(crops, [[0, 1380], [1380, 420]]);
  assert.equal(images.length, 2);
  assert.equal(placement.pageIndex, images[1].pageIndex);
  near(placement.x, 0.6);
  near(placement.width, 0.4);
  near(placement.y, 270 / 282);
  near(placement.height, 10.8 / 282);
});

test("protege o bloco quando um ponto de quebra seguro cair dentro dele", (t) => {
  const { placement, crops } = exportPages(t, 1800, { ...slot, top: 1350, bottom: 1395, blockTop: 1345, blockBottom: 1400 }, [1370]);
  assert.deepEqual(crops, [[0, 1345], [1345, 455]]);
  assert.equal(placement.pageIndex, 1);
});

test("uma quebra abaixo da linha mantém o nome e o documento junto da assinatura", (t) => {
  const clientBlock = { ...slot, top: 1320, bottom: 1370, blockTop: 1314, blockBottom: 1450 };
  const { placement, crops } = exportPages(t, 1800, clientBlock, [1400]);
  assert.deepEqual(crops, [[0, 1314], [1314, 486]]);
  assert.equal(placement.pageIndex, 1);
  near(placement.y, 270.8 / 282);
});

test("a página que começa com um bloco longo ignora quebras no interior dele", (t) => {
  const clientBlock = { ...slot, top: 1260, bottom: 1300, blockTop: 1250, blockBottom: 2500 };
  const { placement, crops } = exportPages(t, 3000, clientBlock, [1450, 2400]);
  assert.deepEqual(crops, [[0, 1250], [1250, 1410], [2660, 340]]);
  assert.equal(placement.pageIndex, 1);
});

test("normaliza pela página inteira mesmo quando o raster cabe em uma única página", (t) => {
  const { placement, images } = exportPages(t, 900, { ...slot, top: 200, bottom: 250, blockTop: 195, blockBottom: 255 });
  assert.deepEqual(images, [{ pageIndex: 0, x: 0, y: 0, width: 200, height: 180 }]);
  assert.equal(placement.pageIndex, 0);
  near(placement.y, 232 / 282);
  near(placement.height, 10 / 282);
});

test("usa a quebra de conteúdo que precede o campo ao localizar a assinatura", (t) => {
  const { placement, crops } = exportPages(t, 1800, slot, [1200]);
  assert.deepEqual(crops, [[0, 1200], [1200, 600]]);
  assert.equal(placement.pageIndex, 1);
  near(placement.y, 234 / 282);
});

test("preserva o corte anterior quando a exportação não tem campo de assinatura", (t) => {
  const { placement, crops, images } = exportPages(t, 1800, undefined, [1370]);
  assert.equal(placement, undefined);
  assert.deepEqual(crops, [[0, 1370], [1370, 430]]);
  assert.deepEqual(images.map(({ height }) => height), [274, 86]);
});

test("rejeita campo fora do raster", (t) => {
  assert.throws(() => exportPages(t, 1800, { ...slot, right: 1001 }), /campo de assinatura/);
});

test("mede o campo e protege o bloco inteiro nas coordenadas do clone rasterizado", () => {
  const slot = {
    getBoundingClientRect: () => ({ left: -9000.5, right: -8700.5, top: -8616.5, bottom: -8560.5 }),
    ownerDocument: { defaultView: { getComputedStyle: () => ({ borderBottomWidth: "2px" }) } },
  };
  const clientBlock = {
    getBoundingClientRect: () => ({ top: -8616.5, bottom: -8510.5 }),
    querySelector: (selector) => selector === "[data-client-signature-slot]" ? slot : null,
  };
  const clone = {
    getBoundingClientRect: () => ({ left: -9400, top: -9600 }),
    querySelector: (selector) => selector === "[data-client-signature-block]" ? clientBlock : null,
  };
  const measurement = pdfUtils.measureSignatureSlot(clone, 1.4);
  near(measurement.left, 564.9);
  near(measurement.right, 973.7);
  near(measurement.top, 1382.5);
  near(measurement.bottom, 1446.9);
  near(measurement.blockTop, 1376.9);
  near(measurement.blockBottom, 1525.3);
});

test("rejeita bloco maior que uma página", (t) => {
  assert.throws(() => exportPages(t, 1800, { ...slot, blockTop: 10 }), /campo de assinatura/);
});
