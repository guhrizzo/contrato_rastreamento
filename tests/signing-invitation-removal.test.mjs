import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const deleted = Symbol("deleted field");
const records = new Map();
const name = "contractSigningInvitations";
const fixture = (id) => name + "/" + id;
const reference = (key) => ({
  key,
  collection: (collection) => ({
    doc: (id) => reference(key + "/" + collection + "/" + id),
    select: () => ({ prefix: key + "/" + collection + "/" }),
  }),
});
const snapshot = (key) => ({
  id: key.split("/").at(-1),
  ref: reference(key),
  exists: records.has(key),
  data: () => records.get(key),
});
const transaction = {
  get: async (target) => target.prefix
    ? { docs: Array.from(records.keys()).filter(key => key.startsWith(target.prefix)).map(snapshot) }
    : snapshot(target.key),
  delete: (ref) => records.delete(ref.key),
  update: (ref, changes) => {
    const data = { ...records.get(ref.key) };
    for (const [field, value] of Object.entries(changes)) {
      if (value === deleted) delete data[field];
      else data[field] = value;
    }
    records.set(ref.key, data);
  },
};
const db = {
  collection: (collection) => ({
    doc: (id) => reference(collection + "/" + id),
    orderBy: (field) => ({
      limit: (limit) => ({
        get: async () => ({
          docs: Array.from(records)
            .filter(([key, data]) => key.startsWith(collection + "/") && key.split("/").length === 2 && data[field] !== undefined)
            .sort(([, first], [, second]) => second[field] - first[field])
            .slice(0, limit)
            .map(([key]) => snapshot(key)),
        }),
      }),
    }),
  }),
  runTransaction: (callback) => callback(transaction),
};
const modulePath = new URL("../lib/signingStore.ts", import.meta.url);
const load = createRequire(modulePath);
const moduleExports = {};
class SigningError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
const source = ts.transpileModule(readFileSync(modulePath, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("require", "exports", source)((moduleName) => {
  if (moduleName === "server-only") return {};
  if (moduleName === "firebase-admin/firestore") return { FieldValue: { delete: () => deleted } };
  if (moduleName === "./firebaseAdmin") return { db };
  if (moduleName === "./signingHttp") return { SigningError };
  if (moduleName === "./signingPolicy") return {};
  if (moduleName === "./signaturePlacement") return load("./signaturePlacement.ts");
  return load(moduleName);
}, moduleExports);
test("excluir bloqueia o link e preserva somente o PDF dos convites assinados", async () => {
  const signed = fixture("signed");
  const pending = fixture("pending");
  records.set(signed, { signedAt: 2000, signedHash: "signed-hash", createdAt: 1000, expiresAt: Date.now() + 60_000, revokedAt: null, challenge: {} });
  records.set(signed + "/original/0000", { bytes: "original" });
  records.set(signed + "/signed/0000", { bytes: "signed" });
  records.set(pending, { signedAt: null, createdAt: 1000, revokedAt: null, challenge: {} });
  records.set(pending + "/original/0000", { bytes: "pending" });
  records.set(fixture("number-42"), { invitationId: "pending" });
  assert.deepEqual(await moduleExports.deleteInvitation("signed"), { archived: true });
  assert.equal(records.get(signed + "/signed/0000").bytes, "signed");
  assert.equal(records.has(signed + "/original/0000"), false);
  assert.equal(records.get(signed).signedHash, "signed-hash");
  assert.equal(records.get(signed).createdAt, undefined);
  assert.equal(records.get(signed).archivedCreatedAt, 1000);
  assert.throws(() => moduleExports.requireActive(records.get(signed), Date.now()), { status: 404 });
  assert.deepEqual(await moduleExports.deleteInvitation("signed"), { archived: true });
  assert.deepEqual(await moduleExports.deleteInvitation("pending"), { archived: false });
  assert.equal(records.has(pending), false);
  assert.equal(records.has(pending + "/original/0000"), false);
  assert.equal(records.has(fixture("number-42")), true);
  assert.deepEqual((await moduleExports.listInvitations(null)).items, []);
  const { items } = await moduleExports.listInvitations(null, "archived");
  assert.deepEqual(items.map(item => [item.id, item.status, item.createdAt]), [
    ["signed", "archived", new Date(1000).toISOString()],
  ]);

  const incomplete = fixture("incomplete");
  records.set(incomplete, { signedAt: 2000, createdAt: 1000 });
  records.set(incomplete + "/original/0000", { bytes: "original" });
  await assert.rejects(moduleExports.deleteInvitation("incomplete"), { status: 409 });
  assert.equal(records.get(incomplete + "/original/0000").bytes, "original");
});
