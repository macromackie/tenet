import { posix } from "node:path";
import type * as C from "../contracts/index.ts";
import * as K from "../kernel/index.ts";

export function findingFingerprint(o: C.Obligation, d: C.Defect): K.Digest {
  const path = posix.normalize(d.path.replaceAll("\\", "/"));
  return K.fingerprint({
    clause: o.clause,
    subject: o.subject,
    path,
    code: d.code,
    anchor: d.anchor,
  });
}
