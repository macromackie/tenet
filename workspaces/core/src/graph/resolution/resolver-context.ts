import { Effect } from "effect";
import type { Snapshot } from "../../snapshot/index.ts";
import type { GraphIssue, FileFacts, PackageNode } from "../syntax/file-schema.ts";
import type { FileQueries } from "./file-queries.ts";
import { repoPath } from "./packages.ts";

export type ImportFacts = Pick<FileFacts, "path" | "language" | "globalScript" | "imports">;
export type Probes = { directories: string[]; roles: string[] };
export type Context = Pick<FileQueries, "packages" | "owner"> & { view: Snapshot; probes: Probes };

export class Resolver {
  readonly view: Snapshot;

  readonly gaps: string[] = [];
  readonly missing = new Set<string>();
  #packages?: readonly PackageNode[];
  #owner?: PackageNode | null;
  readonly #ctx: Context;

  constructor(
    ctx: Context,
    readonly file: ImportFacts,
    readonly issues: GraphIssue[],
  ) {
    this.#ctx = ctx;
    this.view = ctx.view;
  }

  directory(path: string) {
    this.#ctx.probes.directories.push(path);
    return this.view.file(path) || this.view.list(path).length;
  }

  roleInput(path: string) {
    this.#ctx.probes.roles.push(path);
  }

  find(paths: readonly string[]) {
    for (const path of new Set(paths)) {
      if (!repoPath(path) || path === ".") continue;
      if (this.view.projectedFile(path)) return path;
      this.missing.add(path);
    }
    return null;
  }

  workspace() {
    return Effect.gen({ self: this }, function* () {
      if (!this.#packages) {
        const result = yield* this.#ctx.packages(".");
        this.issues.push(...(result.issues ?? []));
        this.#packages = result.value;
      }
      return this.#packages;
    });
  }

  root() {
    return Effect.gen({ self: this }, function* () {
      if (this.#owner === undefined) {
        const result = yield* this.#ctx.owner(this.file.path);
        this.issues.push(...(result.issues ?? []));
        this.#owner = result.value;
      }
      return this.#owner?.root ?? ".";
    });
  }
}
