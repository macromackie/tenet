import { expect } from "bun:test";

export function commit(root: string) {
  const git = (...args: string[]) => {
    const command = Bun.spawnSync(
      [
        "git",
        "-c",
        "user.name=Tests",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: root },
    );
    expect(command.exitCode, command.stderr.toString()).toBe(0);
    return command.stdout.toString().trim();
  };
  git("init", "-q");
  git("add", "-A");
  git("commit", "--no-gpg-sign", "-qm", "fixture");
  return git("rev-parse", "HEAD");
}
