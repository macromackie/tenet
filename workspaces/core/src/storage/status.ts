import { strict as assert } from "node:assert";
import { join } from "node:path";
import { records, verifyRequest, type Archive } from "../check/index.ts";
import { snapshot } from "./baseline.ts";
import { io } from "./errors.ts";
import { regular } from "./files.ts";
import { verify } from "./manifest.ts";
import { decode, published } from "./report.ts";
import { visitJournal } from "./sessions.ts";
import type { Store } from "./sqlite.ts";

// Publication writes the manifest after closing the journal and pack. Later changes
// warrant a full audit even when the status inputs themselves still verify.
function changed({ dir, seal }: ReturnType<typeof published>) {
  const report = regular(join(dir, "report.json"));
  const sealed = Math.min(report.mtimeMs, regular(join(dir, "manifest.json")).mtimeMs);
  const expected = new Map(seal.pi.map(({ path, size }) => [path, size]));
  assert.equal(expected.size, seal.pi.length, "Duplicate journal entry");
  let modified = regular(join(dir, "objects.pack")).ctimeMs >= sealed;
  visitJournal(join(dir, "pi"), ({ path, size, ctimeMs }) => {
    assert.equal(expected.get(path), size, "Archive session mismatch");
    expected.delete(path);
    if (ctimeMs >= sealed) modified = true;
  });
  assert.equal(expected.size, 0, "Missing journal entry");
  return modified;
}

export type StatusArchive = Pick<Archive, "report" | "seal" | "get">;
export function statusArchive({ store, run }: { store: Store; run: string }): StatusArchive {
  const data = published({ store, run });
  const { report, seal, dir } = data;
  const { get } = snapshot(store, { seal, dir, head: report.head });
  if (changed(data)) {
    verify({ store, data, dir });
  } else {
    verifyRequest({
      report,
      seal,
      menu: decode({ schema: records.menu, raw: get(seal.menu) }),
      read: get,
      decode: (schema, raw) => decode({ schema, raw }),
    });
  }
  return { report, seal, get: (digest) => io(() => get(digest)) };
}
