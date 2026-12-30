import type { Files } from "../cases.ts";
import type { Case } from "./cases.ts";
const image = "python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14";
const testFailed = 42;

function validPath(path: string) {
  return path.split("/").every((part) => /^[\w-][\w.-]*$/.test(part));
}

function checkPath(path: string) {
  if (!validPath(path)) throw new Error(`Invalid package path ${path}`);
}

export const pythonFile = (path: string) => /^(?:[\w-]+\/)+[\w-]+\.pyi?$/.test(path);

export function sourceFile(path: string) {
  return pythonFile(path) && !/(?:^|\/)(?:tests?\/|test_|conftest\.py)|_test\.pyi?$/.test(path);
}

const sources = new Map<string, ReturnType<typeof download>>();

function revision({ repo, source, tests, before, review }: Case, sha: string) {
  if (repo.split("/").length !== 2 || !/^[0-9a-f]{40}$/.test(sha))
    throw new Error("Use a GitHub owner/repository and a full commit SHA.");
  checkPath(repo);
  checkPath(source);
  const pythonOnly = !!review;
  const includeContext = sha === before && !!(tests || review);
  const key = `${repo}@${sha}/${source}:${pythonOnly}:${includeContext}`;
  if (!sources.has(key)) sources.set(key, download(repo, source, sha, pythonOnly, includeContext));
  return sources.get(key)!;
}

// Keep parent references out of the executable package and the diff under review.
export async function references(task: Case) {
  if (!task.review) return;
  return (await revision(task, task.before)).context;
}

// An accepted fix must face the same tests. Never expose the maintainer's new tests or docs.
export async function loadSource(task: Case, sha = task.before): Promise<Files> {
  const { files } = await revision(task, sha);
  if (!task.tests) return { ...files };
  const { context } = await revision(task, task.before);
  return { ...context, ...files };
}

// Read package files as text in memory. No checkout, extraction or project setup runs on the host.
async function download(
  repo: string,
  source: string,
  sha: string,
  pythonOnly: boolean,
  includeContext: boolean,
) {
  const url = `https://codeload.github.com/${repo}/tar.gz/${sha}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not load ${url} (HTTP ${response.status})`);
  const archive = new Bun.Archive(await response.bytes());
  const files: Files = {};
  const context: Files = {};
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const [path, file] of await archive.files(includeContext ? undefined : `*/${source}/**`)) {
    const name = path.slice(path.indexOf("/") + 1);
    if (name.startsWith(source + "/")) {
      const relative = name.slice(source.lastIndexOf("/") + 1);
      // A reviewed PR can add tests inside the package that reveal the missing behavior.
      if (pythonOnly && !sourceFile(relative)) {
        if (includeContext && validPath(relative) && /\.(pyi?|md|rst)$/.test(relative))
          context[relative] = await file.text();
        continue;
      }
      checkPath(relative);
      files[relative] = decoder.decode(await file.arrayBuffer());
    } else if (/^(tests?\/.*\.py|docs?\/.*\.(md|rst)|README\.(md|rst)|pyproject\.toml)$/.test(name)) {
      if (!validPath(name)) continue;
      context[name] = await file.text();
    }
  }
  if (!Object.keys(files).length) throw new Error(`No files under ${source} in ${repo}@${sha}`);
  return { files, context };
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

export async function execute(files: Files, script: string, tests?: string) {
  for (const path of Object.keys(files)) checkPath(path);
  if (tests) {
    const target = JSON.stringify("/src/" + tests);
    script += `\nimport pytest\nassert pytest.main(["-q", "-p", "no:cacheprovider", "-c", "/dev/null", ${target}]) == 0\n`;
  }
  const docker = Bun.spawn(
    [
      "docker",
      "run",
      ...(tests ? ["--pull=never"] : []),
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
      tests ? "tenet-eval-pytest:1" : image,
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
