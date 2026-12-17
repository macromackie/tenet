import { receiptFor, config, fake, inventory, open, output, target } from "./probe.ts";
import { fixture, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import { Effect } from "effect";
import { type Command, SandboxLive } from "../../src/sandbox/index.ts";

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

effectTest(
  "only rustfmt follows the explicit formatter pin and a changed pin invalidates evidence",
  function* () {
    const root = yield* fixture({ ...files, "mise.toml": formatter });
    const commands: Command[] = [];
    const sandbox = fake((cmd) => {
      commands.push(cmd);
      return Effect.succeed(output());
    });
    const probes = yield* open(yield* inventory(root), sandbox);
    const fmt = yield* receiptFor(probes, "rustfmt");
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
    expect((yield* receiptFor(changed, "rustfmt")).key).not.toBe(fmt.key);
  },
);

const multiple = '[tools]\nrust=["stable", "nightly"]';
const conflicts = [
  {
    name: "conflicting task pins cannot fall back to the compiler",
    expected: "Conflicting rustfmt",
    files: {
      ...files,
      "mise.toml": formatter + '\n[tasks.check]\nrun="rustfmt +stable --check src/lib.rs"',
    },
  },
  {
    name: "a nearer toolchain takes precedence over an ambiguous mise installation list",
    expected: "nightly-1990-01-02",
    sandbox: SandboxLive,
    files: { ...files, "lib/rust-toolchain": "nightly-1990-01-02", "mise.toml": multiple },
  },
  {
    name: "multiple installed versions do not establish a formatter default",
    expected: "Unresolved Rust default",
    files: {
      "tenet.toml": files["tenet.toml"],
      "Cargo.toml": '[package]\nname="lib"\nversion="0.1.0"\nedition="2021"',
      "src/lib.rs": files["lib/src/lib.rs"],
      "mise.toml": multiple,
    },
  },
];
for (const c of conflicts)
  effectTest(c.name, function* () {
    const root = yield* fixture(c.files);
    const probes = yield* open(yield* inventory(root), c.sandbox);
    const receipt = yield* receiptFor(probes, "rustfmt");
    expect(receipt.result).toBe("gap");
    expect(receipt.gaps.join()).toContain(c.expected);
  });
