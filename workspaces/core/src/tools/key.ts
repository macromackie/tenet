import type { Requirements } from "./examples.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import type { Command, Limits, Prepared } from "../sandbox/index.ts";
import { implementation } from "./catalog.ts";
import type { Header } from "./receipt.ts";

export function header(
  adapter: string,
  inputs: Digest,
  limits: Limits,
  launch?: { command: Command; prepared: Prepared; checker: Digest | null; config: Digest },
): Omit<Header, "targets"> {
  const version = adapter + "/2";
  const identity = launch?.prepared.identity ?? implementation;
  const key = fingerprint([
    "probe/2",
    version,
    implementation,
    ...(launch
      ? [
          launch.prepared.details,
          launch.prepared.identity,
          launch.command.argv,
          launch.command.cwd,
          launch.config,
        ]
      : [null, null, null, null, null]),
    inputs,
    launch?.checker ?? null,
    launch ? "private-environment/2" : null,
    launch ? "isolation/5" : null,
    process.platform,
    process.arch,
    limits,
    "bounded-redacted/2",
  ]);
  return { adapter, version, implementation, identity, inputs, key };
}
export function dependent(header: Header, needs: Requirements): Header {
  if (!needs.size) return header;
  const keys = [...needs]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, ids]) => [key, [...ids].sort()]);
  const inputs = fingerprint(["prerequisites/2", header.inputs, keys]);
  return { ...header, inputs, key: fingerprint(["dependencies/2", header.key, inputs]) };
}
