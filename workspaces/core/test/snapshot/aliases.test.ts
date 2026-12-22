import { fixture, effectTest, write } from "../fixture.ts";
import { expect, test } from "bun:test";
import { privateInput } from "../../src/check/evidence/disclosure.ts";
import { mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import {
  capture,
  captureGenerated,
  changedSince,
  hashBytes,
  SnapshotInvalidError,
} from "../../src/snapshot/index.ts";
import { validateManifest } from "../../src/sandbox/index.ts";

effectTest(
  "explicit alias reads follow frozen directories but discovery and mounts stay canonical",
  function* () {
    const root = yield* fixture({ "skills/a/SKILL.md": "doc", "skills/a/script.ts": "export {}" });
    mkdirSync(join(root, "aliases"));
    symlinkSync("../skills", join(root, "aliases/all"));
    symlinkSync("aliases/all/a", join(root, "one"));
    const revision = yield* capture(root, null);
    const view = revision.head;
    expect(view.list("one")).toEqual(["one/SKILL.md", "one/script.ts"]);
    expect(view.file("one/SKILL.md")).toEqual(view.file("skills/a/SKILL.md"));
    expect(view.file("one")).toEqual({
      mode: "symlink",
      hash: hashBytes(Buffer.from("aliases/all/a")),
    });
    expect(view.glob("one/*.ts")).toEqual(["one/script.ts"]);
    expect(view.glob("aliases/*")).toEqual(["aliases/all"]);
    expect(view.glob("**/*.ts")).toEqual(["skills/a/script.ts"]);
    const files = view.manifest.members.map(({ path, entry }) => ({ path, entry }));
    yield* validateManifest(view, files);
    for (const selected of [
      files.filter((f) => !f.path.endsWith(".ts")),
      [{ path: "one/SKILL.md", entry: view.file("one/SKILL.md") }],
    ])
      expect((yield* Effect.flip(validateManifest(view, selected)))._tag).toBe(
        "SandboxInvalidError",
      );
    expect(yield* Effect.flip(captureGenerated(revision, ["skills/a/gen.ts"]))).toBeInstanceOf(
      SnapshotInvalidError,
    );
    unlinkSync(join(root, "one"));
    symlinkSync("skills/a", join(root, "one"));
    expect(yield* changedSince(revision)).toBeTrue();
  },
);

effectTest(
  "reject escape, dangling, authority duplication, redirect and containment cycles",
  function* () {
    for (const links of [
      [["one", "../external"]],
      [["one", "/tmp"]],
      [["one", "missing"]],
      [["one", "skills/x/"]],
      [["one", "skills/../skills"]],
      [["one", "one"]],
      [
        ["one", "two"],
        ["two", "one"],
      ],
      [["skills/loop", "../skills"]],
      [
        ["skills/to", "../other"],
        ["other/to", "../skills"],
      ],
      [[".contracts", "skills"]],
      [["one", "policy"]],
      [
        ["one", "skills"],
        ["two", "one/nope"],
      ],
    ] as const) {
      const root = yield* fixture({
        "skills/x": "ok",
        "other/y": "ok",
        "policy/.contracts/p/CONTRACT.md": "authority",
      });
      for (const [path, target] of links) symlinkSync(target, join(root, path));
      expect(yield* Effect.flip(capture(root, null))).toBeInstanceOf(SnapshotInvalidError);
    }
  },
);

effectTest("Bazel output symlinks never hide ordinary untracked files", function* () {
  const root = yield* fixture({});
  symlinkSync("/tmp/foreign", join(root, "bazel-bin"));
  write(root, "bazel-rules.ts", "source");
  expect((yield* capture(root, null)).head.glob("**/*")).toEqual(["bazel-rules.ts"]);
});

test("only complete placeholder headers in closed HTTP examples permit retention", () => {
  const header = "Authorization: Bearer ";
  const fenced = (line: string) => "```http\n  " + line + "\n```";
  for (const name of [
    "YOUR_API_KEY",
    "example-token",
    "sk-...placeholder",
    "<live Nexus browser-session token>",
  ]) {
    const example = fenced(header + name);
    expect(privateInput("docs/readme.md", Buffer.from(example))).toBeFalse();
    expect(privateInput("auth.ts", Buffer.from(example))).toBeTrue();
    expect(privateInput("docs/readme.md", Buffer.from(header + name))).toBeTrue();
  }
  for (const value of [
    "example-token-real",
    "sk-123placeholder",
    "YOUR_API_KEY more",
    "example-token\n  continued-value",
    "<some credential>",
  ])
    expect(privateInput("README.md", Buffer.from(fenced(header + value)))).toBeTrue();
  for (const source of [
    "  AUTHORIZATION: Basic abc",
    "Authorization:\u00a0Bearer actual",
    "Authorization:\n Bearer actual",
    "\tAuthorization: Bearer key",
    "-----BEGIN PRIVATE KEY-----",
    "```http\n" + header + "example-token",
  ])
    expect(
      privateInput("README.md", Buffer.from(fenced(header + "example-token") + "\n" + source)),
    ).toBeTrue();
});

test("an inline marker is ordinary text while a standalone header or encoded payload is sensitive", () => {
  const marker = "-----BEGIN PRIVATE KEY-----";
  const inspect = (text: string) => privateInput("example.rs", Buffer.from(text));
  expect(inspect('text.contains("' + marker + '")')).toBeFalse();
  expect(inspect("  " + marker)).toBeTrue();
  const body = "Z".repeat(48);
  expect(inspect('key = "' + marker + "\\n" + body + '"')).toBeTrue();
  expect(inspect('concat!("' + marker + '\\n",\n  "' + body + '")')).toBeTrue();
});
