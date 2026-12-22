import { gitExecutable } from "../../src/snapshot/index.ts";
import { expect } from "bun:test";
import { dirname } from "node:path";
export function git(root: string, ...args: string[]) {
  const result = Bun.spawnSync(
    [
      gitExecutable(root),
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "maintenance.auto=false",
      ...args,
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_TERMINAL_PROMPT: "0",
        GIT_CEILING_DIRECTORIES: dirname(root),
      },
    },
  );
  expect(result.exitCode, "git " + args.join(" ") + ": " + result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}
