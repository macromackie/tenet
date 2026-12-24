import type { Files } from "../cases.ts";
const image = "python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14";
const testFailed = 42;

function checkPath(path: string) {
  if (path.split("/").some((part) => !/^[\w-][\w.-]*$/.test(part)))
    throw new Error(`Invalid package path ${path}`);
}

const sources = new Map<string, Promise<Files>>();

export async function loadSource(repo: string, source: string, sha: string): Promise<Files> {
  if (repo.split("/").length !== 2 || !/^[0-9a-f]{40}$/.test(sha))
    throw new Error("Use a GitHub owner/repository and a full commit SHA.");
  checkPath(repo);
  checkPath(source);
  const key = `${repo}@${sha}/${source}`;
  if (!sources.has(key)) sources.set(key, download(repo, source, sha));
  return { ...(await sources.get(key)!) };
}

// Read package files as text in memory. No checkout, extraction or project setup runs on the host.
async function download(repo: string, source: string, sha: string) {
  const url = `https://codeload.github.com/${repo}/tar.gz/${sha}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  const archive = new Bun.Archive(await response.bytes());
  const files: Files = {};
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const [path, file] of await archive.files(`*/${source}/**`)) {
    const name = path.slice(path.indexOf("/") + 1);
    if (!name.startsWith(source + "/")) continue;
    const relative = name.slice(source.lastIndexOf("/") + 1);
    checkPath(relative);
    files[relative] = decoder.decode(await file.arrayBuffer());
  }
  if (!Object.keys(files).length) throw new Error(`No files under ${source} in ${repo}@${sha}`);
  return files;
}

// Send one test to a fresh container over stdin. The child can print at most the size of its
// temporary filesystem. Keep the end of its output, where Python reports assertion failures.
const run = `
import json, pathlib, secrets, subprocess, sys, tempfile
files, script = json.load(sys.stdin)
for path, source in files.items():
    file = pathlib.Path("/src", path)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(source)
    file.chmod(0o444)
# Importing the candidate can exit with status zero before a single assertion runs.
finished = secrets.token_hex(16)
script += f"\\nprint('{finished}')\\n"
with tempfile.TemporaryFile() as log:
    child = subprocess.run([sys.executable, "-B", "-"], input=script.encode(),
        env={"PATH": "/usr/local/bin:/usr/bin:/bin", "PYTHONPATH": "/src", "HOME": "/tmp"},
        stdout=log, stderr=subprocess.STDOUT)
    log.seek(max(0, log.tell()-4096))
    output = log.read(4096)
    marker = (finished+"\\n").encode()
    sys.stdout.buffer.write(output.removesuffix(marker))
    if child.returncode or not output.endswith(marker):
        sys.exit(${testFailed})
`;

export async function execute(files: Files, script: string) {
  for (const path of Object.keys(files)) checkPath(path);
  const docker = Bun.spawn(
    [
      "docker",
      "run",
      "--rm",
      "-i",
      "--network=none",
      "--read-only",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      "--user=65534:65534",
      "--pids-limit=32",
      "--memory=256m",
      "--cpus=1",
      "--log-driver=none",
      "--tmpfs=/src:rw,nosuid,nodev,noexec,size=16m",
      "--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=32m",
      "--workdir=/tmp",
      image,
      "timeout",
      "-k",
      "1",
      "10",
      "python",
      "-IB",
      "-c",
      run,
    ],
    {
      stdin: Buffer.from(JSON.stringify([files, script])),
      stdout: "pipe",
      stderr: "pipe",
      timeout: 90_000,
    },
  );
  const [code, output, error] = await Promise.all([
    docker.exited,
    docker.stdout.text(),
    docker.stderr.text(),
  ]);
  if (code === 124 || code === 137)
    return { ok: false, output: "The test exceeded its time or memory limit." };
  if (code === testFailed) return { ok: false, output: output || "The test exited before finishing." };
  if (code !== 0) throw new Error(`Docker failed (${code}). ${error.slice(-2000)}`);
  return { ok: true, output };
}
