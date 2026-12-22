import { posix } from "node:path";
import type { Snapshot } from "../../snapshot/index.ts";
import type { FileRole, PackageNode } from "../../graph/index.ts";

type Input = {
  path: string;
  owner: PackageNode | null;
  role: FileRole;
  snapshot?: Snapshot;
  filenameRoles?: readonly string[] | undefined;
};
type Result = { conforms: boolean | null; reason: string | null; suggestion: string | null };

const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const suffixes = new Set([
  "test",
  "spec",
  "story",
  "stories",
  "config",
  "d",
  "bench",
  "e2e",
  "integration",
  "unit",
]);
function suffix(file: string, adopted: readonly string[] = []) {
  const extension = /\.(?:[cm]?ts|tsx)$/u.exec(file)?.[0];
  if (!extension) return;
  let end = file.length - extension.length;
  while (end > 0) {
    const start = file.lastIndexOf(".", end - 1);
    if (start < 0) break;
    const role = file.slice(start + 1, end);
    if (!suffixes.has(role) && !adopted.includes(role)) break;
    end = start;
  }
  return file.slice(end);
}
const reserved = new Set(["unsafe_", "__tests__", "__fixtures__", "__mocks__", "__snapshots__"]);
const segment = /^\[(?:\.\.\.)?[\w-]+\]$|^\[\[\.\.\.[\w-]+\]\]$/u;

function routeRoot(owner: PackageNode | null, dirs: string[]) {
  const deps = owner?.dependencies ?? [];
  const start = dirs[0] === "src" ? 1 : 0;
  const root = dirs[start];
  if (deps.includes("next") && (root === "app" || root === "pages"))
    return { root, depth: start + 1 };
  if (!deps.some((name) => /^@tanstack\/(?:react|solid|vue)-router$/u.test(name))) return null;
  if (root === "routes") return { root, depth: start + 1 };
  if (dirs.slice(start, start + 2).join("/") === "app/routes")
    return { root: "routes", depth: start + 2 };
  return null;
}

type Route = ReturnType<typeof routeRoot>;
function routeName(route: Route, name: string, depth: number, file: boolean) {
  if (!route || depth < route.depth) return false;
  const atRoot = file && depth === route.depth;
  if (route.root === "routes") return tanstackName(name, atRoot);
  if (route.root === "app")
    return !file && (segment.test(name) || /^(?:\([\w-]+\)|@[\w-]+)$/u.test(name));
  if (atRoot && /^_(?:app|document|error)$/u.test(name)) return true;
  return segment.test(name);
}

function tanstackName(name: string, root: boolean) {
  if (name === "__root") return root;
  return name
    .split(".")
    .every(
      (part) => /^\$(?:[a-zA-Z_]\w*)?$/u.test(part) || kebab.test(part.replace(/^_|_$/gu, "")),
    );
}

function kebabCase(value: string) {
  return value
    .replace(/([A-Z]+)([A-Z][a-z])/gu, "$1-$2")
    .replace(/([a-z0-9])([A-Z])/gu, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
}

function parts({ path, owner, role, filenameRoles }: Input) {
  const prefix = owner && owner.root !== "." ? owner.root + "/" : "";
  const dirs = path.slice(prefix.length).split("/");
  const file = dirs.pop() ?? "";
  const ending = suffix(file, filenameRoles);
  const stem = ending ? file.slice(0, -ending.length) : file;
  return {
    prefix,
    dirs,
    ending: role === "generated" ? undefined : ending,
    stem,
    route: routeRoot(owner, dirs),
  };
}

export function ordinaryName(input: Input) {
  const { route, dirs, stem, ending } = parts(input);
  if (!ending || routeName(route, stem, dirs.length, true)) return null;
  if (kebab.test(stem)) return "kebab-case";
  if (/^[a-z][a-zA-Z0-9]*$/u.test(stem)) return "camelCase";
  if (/^[A-Z][a-zA-Z0-9]*$/u.test(stem)) return "PascalCase";
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/u.test(stem)) return "snake_case";
  return "other filenames";
}

export function evaluateName(input: Input): Result {
  const { prefix, dirs, stem, ending, route } = parts(input);
  if (!ending) return { conforms: null, reason: null, suggestion: null };
  const corrected = dirs.map((dir, i) => {
    if (kebab.test(dir) || reserved.has(dir) || routeName(route, dir, i, false)) return dir;
    return kebabCase(dir);
  });
  const invalidDir = dirs.find((dir, i) => dir !== corrected[i]);
  const validStem = kebab.test(stem) || routeName(route, stem, dirs.length, true);
  if (!invalidDir && validStem) return { conforms: true, reason: null, suggestion: null };
  const reason = invalidDir
    ? "Source directories use kebab-case. Check " + invalidDir + "."
    : "Source filenames use kebab-case.";
  const name = validStem ? stem : kebabCase(stem);
  if (!name || corrected.includes("")) return { conforms: false, reason, suggestion: null };
  const file = name + ending;
  const suggestion = invalidDir ? prefix + [...corrected, file].join("/") : file;
  return correction(input, reason, suggestion);
}

function correction({ path, snapshot }: Input, reason: string, suggestion: string): Result {
  const target = suggestion.includes("/")
    ? suggestion
    : posix.join(posix.dirname(path), suggestion);
  if (snapshot && (snapshot.projectedFile(target) || snapshot.list(target).length))
    return {
      conforms: false,
      reason: reason + " " + target + " already exists.",
      suggestion: null,
    };
  return { conforms: false, reason, suggestion };
}
