// Contracts: one Markdown file per rule, and the files each one governs.
import { posix } from "node:path";
import { CannotRun, type Change, type Snapshot } from "./git.ts";

export type Contract = {
  /** The file name, with the folder in front when the contract lives below the root. */
  id: string;
  path: string;
  title: string;
  /** Everything below the front matter. This is what a reviewer reads. */
  text: string;
  /** Path patterns, from the root of the repository. */
  applies: string[];
  governs: (path: string) => boolean;
};

const CONTRACT_PATH = /^(?:(.*)\/)?\.contracts\/([^/]+)\.md$/;
const FRONT_MATTER = /^\s*---\s*\n([\s\S]*?)\s*\n---\s*(?:\n([\s\S]*))?$/;

export const isContractPath = (path: string) => CONTRACT_PATH.test(path);

export function loadContracts({ paths, readAll }: Pick<Snapshot, "paths" | "readAll">): Contract[] {
  const files = readAll([...paths].filter(isContractPath));
  const contracts: Contract[] = [];
  const problems: string[] = [];
  for (const [path, source] of files) {
    const contract = parseContract(path, source);
    if (typeof contract === "string") problems.push(`${path}: ${contract}`);
    else if (contract) contracts.push(contract);
  }
  if (problems.length) throw new CannotRun(problems.join("\n"));
  return contracts;
}

/** The contract in a file, a sentence saying what is wrong with it, or nothing when the file is ordinary Markdown. */
export function parseContract(path: string, source: string): Contract | string | undefined {
  const [, folder = "", name = ""] = CONTRACT_PATH.exec(path) ?? [];
  const [, head, body = ""] = FRONT_MATTER.exec(source) ?? [];
  if (head === undefined) return undefined;
  let settings: Record<string, unknown>;
  try {
    settings = (Bun.YAML.parse(head) ?? {}) as Record<string, unknown>;
  } catch {
    return `The lines between --- are not valid YAML. A pattern that starts with * needs quotes: applies: "**/*.ts"`;
  }
  const { applies: given, ...others } = settings;
  const [other] = Object.keys(others);
  if (other) return `"${other}" is not a contract setting. The only one is "applies".`;
  const patterns = [given]
    .flat()
    .filter((pattern) => typeof pattern === "string" && pattern !== "") as string[];
  if (!patterns.length) return `Say which files the contract governs, for example "applies: src/**".`;
  if (patterns.some((pattern) => pattern.startsWith("!")))
    return `A pattern cannot start with "!". Put what the contract should leave alone under "## Allowed".`;
  const title = /^# (.+)$/m.exec(body)?.[1]?.trim();
  if (!title)
    return `Give the contract a title that states the rule, for example "# Only the queue retries".`;
  if (!/^## Breaks\s*$/m.test(body)) return `Add a "## Breaks" section with an example that breaks the rule.`;
  const applies = patterns.map((pattern) => posix.join(folder, pattern));
  // The folder is not part of the glob, because its name can hold brackets.
  const under = folder && `${folder}/`;
  const globs = patterns.map((pattern) => new Bun.Glob(posix.normalize(pattern)));
  const governs = (changed: string) =>
    changed.startsWith(under) && globs.some((glob) => glob.match(changed.slice(under.length)));
  return { id: posix.join(folder, name), path, title, text: body.trim(), applies, governs };
}

/** The changed files a contract governs. A renamed file also keeps the contracts of its old path. */
export const governed = ({ governs }: Contract, changes: Change[]): Change[] =>
  changes.filter(({ path, from }) => governs(path) || (from !== undefined && governs(from)));
