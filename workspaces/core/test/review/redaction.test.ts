import { expect, test } from "bun:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { fauxToolCall as call } from "@earendil-works/pi-ai";
import { hashBytes } from "../../src/snapshot/index.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";
import { redact } from "../../src/review/errors.ts";
import { check, fixture, options, pass, reply, results, script } from "./harness.ts";

const controls = [
  '"./browser-session-cookie": "./src/identity/browser-session-cookie.ts"',
  "return a lasting bearer credential",
  "authorization: `Bearer ${secret}`,",
];
const credential = "a8P93EXAMPLE99";
test("safe export names, prose and pure interpolation survive while concrete values disappear", () => {
  for (const line of [...controls, "authorization: `Bearer ${session.accessToken}`,"]) {
    expect(redact(line)).toBe(line);
    const encoded = JSON.stringify({ text: line });
    expect(redact(encoded)).toBe(encoded);
  }
  for (const line of [
    "authorization: `Bearer ${secret}" + credential + "`",
    "authorization: `Bearer " + credential + "${secret}`",
    'authorization: `Bearer ${"' + credential + '"}`',
    "Authorization: Bearer " + credential,
    "Authorization: Basic " + credential,
    "const payload = " + JSON.stringify(JSON.stringify({ password: credential })) + ";",
    "Authorization: Bearer\n" + credential,
    'password = "prefix" +\n "' + credential + '"',
    'client_secret = "two words ' + credential + '"',
    '{"pass\\u0077ord":"' + credential + '"}',
    "Cookie: sid=1234; session=" + credential,
    "sk-" + credential,
    "ghp_" + credential,
    'apiKey: "' + credential + '"',
    'accessToken: "' + credential + '"',
    "-----BEGIN RSA PRIVATE KEY-----\n" + credential + "\n-----END RSA PRIVATE KEY-----",
  ]) {
    for (const value of [
      line,
      JSON.stringify({ text: line }),
      JSON.stringify({ data: JSON.stringify({ line }) }),
    ])
      expect(redact(value), value).not.toContain(credential);
  }
});

test("numbered reads preserve citable safe neighbors and withhold sensitive ranges", async () => {
  using repo = fixture();
  const lines = [
    ...controls.flatMap((line) => [line, 'const password = "' + credential + '";']),
    'const password = "' + "x".repeat(18000) + credential + '";',
    'const clientSecret = "part" +',
    '  "' + credential + '";',
  ];
  writeFileSync(join(repo.root, "mail.ts"), lines.join("\n"));
  const claim = "C1";
  const delivered: string[] = [];
  const f = script((ctx) => {
    const outputs = results(ctx);
    if (!outputs.length)
      return reply(
        call("read", { kind: "policy", claim }),
        call("read", { kind: "file", claim, path: "mail.ts" }),
      );
    delivered.push(...outputs);
    const refs = outputs.flatMap((s) => JSON.parse(s).refs ?? []);
    return reply(call("finish", { decide: [pass(claim, refs)] }));
  });
  const events: ChecklistDoc[] = [];
  const r = await check(repo.root, f.stream, options, events);
  expect(delivered.join("")).not.toContain(credential);
  expect(delivered.join("")).toContain("Sensitive line withheld");
  expect(delivered.join("")).not.toContain("x".repeat(100));
  const files = events.at(-1)?.evidence.filter((e) => e.kind === "file");
  expect(files?.map((e) => e.excerpt).sort()).toEqual(
    controls.map((line) => hashBytes(Buffer.from(line))).sort(),
  );
  expect(r.exit).toBe(0);
});
