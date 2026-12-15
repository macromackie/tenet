import { Effect } from "effect";
import { SnapshotInvalidError } from "./errors.ts";

export type Rule = { glob: Bun.Glob; base: number | null; directory: boolean; ignore: boolean };

function trimPattern(line: string) {
  let end = line.length;
  while (line[end - 1] === " ") end--;
  if (end === line.length) return line;
  let escaped = false;
  for (let i = end - 1; line[i] === "\\"; i--) escaped = !escaped;
  return line.slice(0, escaped ? end + 1 : end);
}

const classes = new Map([
  ["alnum", "A-Za-z0-9"],
  ["alpha", "A-Za-z"],
  ["blank", " \t"],
  ["digit", "0-9"],
  ["lower", "a-z"],
  ["space", " \t\r\n\v\f"],
  ["upper", "A-Z"],
  ["xdigit", "A-Fa-f0-9"],
  ["cntrl", "\x01-\x1f\x7f"],
  ["graph", "\\!-~"],
  ["print", " -~"],
  ["punct", "\\!-/:-@\\[-\x60{-~"],
]);

function gitPattern(pattern: string) {
  let bracket = false;
  let unsupported = false;
  const glob = pattern.replace(/\\.|\\$|\[:[^\]]*:\]|[[\]{}]|^!/gu, (part) => {
    if (part === "\\") unsupported = true;
    if (part.startsWith("\\")) return part;
    if (bracket && part.startsWith("[:")) {
      const range = classes.get(part.slice(2, -2));
      if (!range) unsupported = true;
      return range ?? "";
    }
    if (part === "[") bracket = true;
    if (part === "]") bracket = false;
    return "{}!".includes(part) ? "\\" + part : part;
  });
  const message = "Unsupported .gitignore pattern " + pattern;
  if (bracket || unsupported) return Effect.fail(new SnapshotInvalidError({ message }));
  return Effect.try({
    try: () => new Bun.Glob(glob),
    catch: (cause) => new SnapshotInvalidError({ message, cause }),
  });
}

function rule(line: string, parent: string): Effect.Effect<Rule | null, SnapshotInvalidError> {
  if (line.startsWith("#")) return Effect.succeed(null);
  const ignore = !line.startsWith("!");
  const value = trimPattern(ignore ? line : line.slice(1));
  const directory = value.endsWith("/");
  const pattern = directory ? value.slice(0, -1) : value;
  if (!pattern) return Effect.succeed(null);
  const base = pattern.includes("/") ? (parent ? parent.length + 1 : 0) : null;
  return Effect.map(gitPattern(pattern.replace(/^\//u, "")), (glob) => ({
    glob,
    base,
    directory,
    ignore,
  }));
}

export function extendRules(text: string, parent: string, inherited: Rule[]) {
  return Effect.gen(function* () {
    const rules = inherited.slice();
    for (const line of text.replace(/^\uFEFF/u, "").split(/\r?\n/u)) {
      const entry = yield* rule(line, parent);
      if (entry) rules.push(entry);
    }
    return rules;
  });
}

export function ignored(rules: Rule[], path: string, name: string, directory: boolean) {
  const match = rules.findLast((r) => {
    if (r.directory && !directory) return false;
    return r.glob.match(r.base === null ? name : path.slice(r.base));
  });
  return match?.ignore ?? false;
}
