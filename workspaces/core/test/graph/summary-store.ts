import { Effect } from "effect";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type DerivedSummaryIdentity,
  type DerivedSummaryStoreShape,
  fingerprint,
  hashBytes,
} from "../../src/snapshot/index.ts";

export class SummaryFiles implements DerivedSummaryStoreShape {
  readonly reads: DerivedSummaryIdentity[] = [];
  readonly writes: DerivedSummaryIdentity[] = [];
  readonly directory: string;
  constructor(root: string) {
    this.directory = join(root, ".tenet/v2/summaries");
    mkdirSync(this.directory, { recursive: true });
  }
  file(identity: DerivedSummaryIdentity) {
    return join(this.directory, fingerprint(identity).slice(3));
  }
  read(identity: DerivedSummaryIdentity) {
    return Effect.sync(() => {
      this.reads.push(identity);
      const path = this.file(identity);
      return existsSync(path) ? readFileSync(path) : null;
    });
  }
  write(identity: DerivedSummaryIdentity, bytes: Uint8Array) {
    return Effect.sync(() => {
      this.writes.push(identity);
      writeFileSync(this.file(identity), bytes);
      return hashBytes(bytes);
    });
  }
}
