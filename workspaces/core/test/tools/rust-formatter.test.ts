import { expect } from "bun:test";
import { Effect } from "effect";
import { type Command, SandboxLive } from "../../src/sandbox/index.ts";
import {
  config,
  fake,
  fixture,
  inventory,
  open,
  output,
  scenario,
  target,
  write,
} from "./probe.ts";

const files = {
  "tenet.toml": config("rust@1"),
  "rust-toolchain.toml": '[toolchain]\nchannel="stable"',
  "rustfmt.toml": 'style_edition="2024"',
  "Cargo.toml": '[workspace]\nmembers=["lib"]\n[workspace.package]\nedition="2021"',
  "lib/Cargo.toml": '[package]\nname="lib"\nversion="0.1.0"\nedition.workspace=true',
  "lib/src/lib.rs": "pub fn run() {}",
};
const formatter =
  '[tasks.format]\ndir="{{ config_root }}"\nrun="cargo +nightly-2026-10-27 fmt --all -- --check"';

scenario(
  "only rustfmt follows the explicit formatter pin and a changed pin invalidates evidence",
  function* () {
    const root = yield* fixture({ ...files, "mise.toml": formatter });
    const commands: Command[] = [];
    const sandbox = fake((cmd) => {
      commands.push(cmd);
      return Effect.succeed(output());
    });
    const probes = yield* open(yield* inventory(root), sandbox);
    const fmt = (yield* probes.await(target(probes, "rustfmt"))).receipt;
    yield* probes.await(target(probes, "cargo"));
    expect(fmt.result).toBe("pass");
    const command = commands.find((c) => c.argv[0] === "rustfmt");
    expect(command?.formatter?.pin).toBe("nightly-2026-10-27");
    expect(command?.argv).toEqual([
      "rustfmt",
      "--check",
      "--files-with-diff",
      "./src/lib.rs",
      "--edition",
      "2021",
    ]);
    expect(command?.files.map((f) => f.path)).toContain("rustfmt.toml");
    expect(commands.find((c) => c.argv[0] === "cargo")?.formatter).toBeUndefined();
    write(root, "mise.toml", formatter.replace("10-27", "10-28"));
    const changed = yield* open(yield* inventory(root), sandbox);
    expect((yield* changed.await(target(changed, "rustfmt"))).receipt.key).not.toBe(fmt.key);
  },
);

scenario("conflicting task pins cannot fall back to the compiler", function* () {
  const root = yield* fixture({
    ...files,
    "mise.toml": formatter + '\n[tasks.check]\nrun="rustfmt +stable --check src/lib.rs"',
  });
  const probes = yield* open(
    yield* inventory(root),
    fake(() => Effect.succeed(output())),
  );
  const receipt = (yield* probes.await(target(probes, "rustfmt"))).receipt;
  expect(receipt.result).toBe("gap");
  expect(receipt.gaps.join()).toContain("Conflicting rustfmt");
});

scenario(
  "a nearer toolchain takes precedence over an ambiguous mise installation list",
  function* () {
    const root = yield* fixture({
      ...files,
      "lib/rust-toolchain": "nightly-1990-01-02",
      "mise.toml": '[tools]\nrust=["stable", "nightly"]',
    });
    const probes = yield* open(yield* inventory(root), SandboxLive);
    const receipt = (yield* probes.await(target(probes, "rustfmt"))).receipt;
    expect(receipt.result).toBe("gap");
    expect(receipt.gaps.join()).toContain("nightly-1990-01-02");
  },
);

scenario("multiple installed versions do not establish a formatter default", function* () {
  const root = yield* fixture({
    "tenet.toml": config("rust@1"),
    "Cargo.toml": '[package]\nname="lib"\nversion="0.1.0"\nedition="2021"',
    "src/lib.rs": files["lib/src/lib.rs"],
    "mise.toml": '[tools]\nrust=["stable", "nightly"]',
  });
  const probes = yield* open(
    yield* inventory(root),
    fake(() => Effect.succeed(output())),
  );
  const receipt = (yield* probes.await(target(probes, "rustfmt"))).receipt;
  expect(receipt.result).toBe("gap");
  expect(receipt.gaps.join()).toContain("Unresolved Rust default");
});
