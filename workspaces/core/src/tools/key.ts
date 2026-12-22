import type { Requirements } from "./examples.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import type { Command, Limits, Prepared } from "../sandbox/index.ts";
import type { Header, Settled } from "./receipt.ts";
import { familySources, implementation as shared } from "./catalog.ts";
import { probeDigests } from "./implementation.ts";

const families = probeDigests(shared, familySources);
const unknown = fingerprint(["unclassified/1", shared, [...families]]);

export function header(
  adapter: string,
  inputs: Digest,
  limits: Limits,
  launch?: { command: Command; prepared: Prepared; checker: Digest | null; config: Digest },
): Omit<Header, "targets"> {
  const version = adapter + "/2";
  const [family = adapter] = adapter.split("@", 1);
  const implementation = families.get(family) ?? unknown;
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

// Keep the menu stable before dispatch. The receipt also binds the exact outcomes
// used to project coverage onto this target's subjects.
export function consumed(header: Header, prior: readonly Settled[]): Header {
  if (!prior.length) return header;
  const inputs = fingerprint([
    "consumed/1",
    header.inputs,
    prior.map((p) => [p.receipt.key, p.object]),
  ]);
  return { ...header, inputs };
}
