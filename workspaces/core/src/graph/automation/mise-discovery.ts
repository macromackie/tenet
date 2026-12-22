import { posix } from "node:path";

export const miseFiles = [
  "mise.toml",
  ".mise.toml",
  ".config/mise/config.toml",
  ".mise/config.toml",
];
export const fileTask = /(?:^|\/)(?:mise-tasks|\.mise\/tasks|\.config\/mise\/tasks)\/(.+)$/u;

export function configRoot(path: string) {
  const task = fileTask.exec(path);
  if (task) return path.slice(0, task.index) || ".";
  const config = miseFiles.find((file) => path === file || path.endsWith("/" + file));
  return config ? path.slice(0, -config.length).replace(/\/$/u, "") || "." : posix.dirname(path);
}

export function directory(cwd: string, value: string) {
  const temporary = /^\$\(mktemp -d (\/tmp\/[\w.-]*X{3,})\)((?:\/[\w-]+)*)$/u.exec(value);
  if (temporary) return temporary[1] + (temporary[2] ?? "");
  const root = value.replace(/^\$\{\{\s*github\.workspace\s*\}\}/u, "$GITHUB_WORKSPACE");
  const absolute = /^\$(?:GITHUB_WORKSPACE|\{GITHUB_WORKSPACE\})(?:\/|$)/u;
  const path = absolute.test(root) ? root.replace(absolute, "./") : root;
  if (!path || /^[~/]|[\x24\x60{}*?\\]/u.test(path)) return;
  if (cwd === "$" && !absolute.test(root)) return;
  const resolved = posix.join(absolute.test(root) ? "." : cwd, path).replace(/\/$/u, "");
  if (/^(?:\.\.(?:\/|$)|\/)/u.test(resolved)) return;
  return resolved;
}

export function configPath(root: string, value: string) {
  return directory(root, value.replace(/^\{\{\s*config_root\s*\}\}/u, "."));
}

export function effectiveDirectory(argv: string[], cwd: string) {
  const bin = String(argv[0]);
  let i = 1;
  if (argv[1] === "run") i++;
  if (!["mise", "bun", "tofu"].includes(bin)) return cwd;
  const flag = argv[i] ?? "";
  const supported =
    bin === "mise" ? /^(?:-C|--cd)(?:=|$)/u : bin === "bun" ? /^--cwd(?:=|$)/u : /^-chdir=/u;
  if (!supported.test(flag)) return cwd;
  const inline = flag.includes("=");
  const value = inline ? flag.slice(flag.indexOf("=") + 1) : argv[i + 1];
  argv.splice(i, inline ? 1 : 2);
  return directory(cwd, value ?? "");
}

export function discoverTask(
  tasks: Map<string, string>,
  searched: Set<string>,
  cwd: string,
  name: string,
) {
  if (!directory(".", cwd)) return;
  for (let root = cwd; ; root = posix.dirname(root)) {
    for (const file of miseFiles) searched.add(posix.join(root, file));
    for (const dir of ["mise-tasks", ".mise/tasks", ".config/mise/tasks"])
      searched.add(posix.join(root, dir, name.replaceAll(":", "/")));
    const target = tasks.get("mise:" + root + ":" + name);
    if (target || root === ".") return target;
  }
}

type Registry = { tasks: Map<string, string>; searched: Set<string> };
export function selectors(argv: string[]) {
  const runs: string[][] = [[]];
  for (const word of argv.slice(2)) {
    if (word === ":::") runs.push([]);
    else runs.at(-1)?.push(word);
  }
  return runs;
}

export function targets(graph: Registry, cwd: string, name: string) {
  if (!name.startsWith("//")) {
    const key = discoverTask(graph.tasks, graph.searched, cwd, name);
    return key ? [key] : [];
  }
  return monorepo(graph, cwd, name);
}
function monorepo(graph: Registry, cwd: string, name: string) {
  const match = /^\/\/([\w./*-]*):([\w.:-]+)$/u.exec(name);
  if (!match || !directory(".", cwd)) return [];
  const root = match[1] || ".";
  if (root.split("/").includes("..") || root.startsWith("/")) return [];
  const pattern = new Bun.Glob(root);
  const result = [];
  for (const [key, target] of graph.tasks) {
    const [, dir] = key.split(":");
    if (!dir || key !== "mise:" + dir + ":" + match[2]) continue;
    if (pattern.match(dir)) result.push(target);
  }
  return result;
}
