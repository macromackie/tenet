/** Decides whether a tool may touch a path of the project. */
import { isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { Option } from 'effect';

/** Input of `resolveProjectPath`. */
export type ResolveProjectPathInput = {
  /** Folders relative to the root that no tool may see, such as the state directory. */
  readonly hidden: readonly string[];
  /** The absolute folder a keeper may read wherever it lies, even inside a hidden folder: its own contract's folder. */
  readonly own: Option.Option<string>;
  readonly path: string;
  readonly root: string;
};

/** A path a tool may use, relative to the root, or why it may not. */
export type ProjectPath = { readonly path: string } | { readonly refused: string };

/** What each refusal is tested on: the path from the root, and the folders no tool may see. */
type CheckInput = { readonly hidden: readonly string[]; readonly path: string };

/** Input of `isOutside`: the fields it reads of `CheckInput`. */
type IsOutsideInput = Pick<CheckInput, 'path'>;

function isOutside({ path }: IsOutsideInput): boolean {
  return path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path);
}

/** Input of `isInGit`: the fields it reads of `CheckInput`. */
type IsInGitInput = Pick<CheckInput, 'path'>;

function isInGit({ path }: IsInGitInput): boolean {
  return path.split(sep).includes('.git');
}

/** Input of `isEnvironmentFile`: the fields it reads of `CheckInput`. */
type IsEnvironmentFileInput = Pick<CheckInput, 'path'>;

function isEnvironmentFile({ path }: IsEnvironmentFileInput): boolean {
  const name = path.split(sep).at(-1) ?? '';

  return name.startsWith('.env');
}

/** Input of `isInCases`: the fields it reads of `CheckInput`. */
type IsInCasesInput = Pick<CheckInput, 'path'>;

/** Exam cases stay out of a keeper's sight, so no check can look for a planted bug's text. */
function isInCases({ path }: IsInCasesInput): boolean {
  const wrapped = `${sep}${path}${sep}`;

  return wrapped.includes(`${sep}assets${sep}cases${sep}`);
}

/** Input of `isHidden`: the path and the hidden folders. */
type IsHiddenInput = CheckInput;

function isHidden({ hidden, path }: IsHiddenInput): boolean {
  return hidden.some((folder) => path === folder || path.startsWith(`${folder}${sep}`));
}

/** The refusals that hold inside a keeper's own folder too. */
const OWN_REFUSALS = [
  { isRefused: isInGit, reason: 'is inside .git' },
  { isRefused: isEnvironmentFile, reason: 'is an environment file' },
  { isRefused: isInCases, reason: 'is inside an assets/cases folder' },
] as const;

/** Each refusal and the test that triggers it, in the order they are checked. */
const REFUSALS = [
  { isRefused: isOutside, reason: 'is outside the project' },
  { isRefused: isInGit, reason: 'is inside .git' },
  { isRefused: isEnvironmentFile, reason: 'is an environment file' },
  { isRefused: isHidden, reason: 'is inside the state directory' },
  { isRefused: isInCases, reason: 'is inside an assets/cases folder' },
] as const;

/** Input of `readOwnPath`. `absolute` is the resolved path. */
type ReadOwnPathInput = { readonly absolute: string; readonly own: Option.Option<string> };

/** The path from the keeper's own folder, when `absolute` lies inside it. */
function readOwnPath({ absolute, own }: ReadOwnPathInput): Option.Option<string> {
  return Option.flatMap(own, (folder) => {
    const between = relative(folder, absolute);
    const rest = normalize(between);

    return Option.liftPredicate(rest, (inside) => !isOutside({ path: inside }));
  });
}

/** Input of `resolveOwnPath`. `rest` is the path from the own folder, and `inside` the path from the root. */
type ResolveOwnPathInput = { readonly absolute: string; readonly inside: string; readonly path: string; readonly rest: string };

/** A path inside the keeper's own folder: refused only inside `.git` or `assets/cases/`, or as an `.env*` file. */
function resolveOwnPath({ absolute, inside, path, rest }: ResolveOwnPathInput): ProjectPath {
  const refusal = OWN_REFUSALS.find((rule) => rule.isRefused({ path: rest }));

  if (refusal !== undefined) {
    return { refused: `${path} ${refusal.reason}` };
  }

  if (isOutside({ path: inside })) {
    return { path: absolute };
  }

  return { path: inside };
}

/**
 * Resolves `path` against the root. It refuses paths outside the project, inside `.git`, a hidden folder or an
 * `assets/cases/` folder, and files named `.env*`. A path inside the keeper's own folder is allowed wherever that
 * folder lies, except inside `.git`, `assets/cases/` or an `.env*` file, and is given back absolute when it is outside
 * the project.
 */
export function resolveProjectPath({ hidden, own, path, root }: ResolveProjectPathInput): ProjectPath {
  const absolute = resolve(root, path);
  const between = relative(root, absolute);
  const inside = normalize(between);
  const ownPath = readOwnPath({ absolute, own });

  if (Option.isSome(ownPath)) {
    return resolveOwnPath({ absolute, inside, path, rest: ownPath.value });
  }

  const refusal = REFUSALS.find((rule) => rule.isRefused({ hidden, path: inside }));

  if (refusal !== undefined) {
    return { refused: `${path} ${refusal.reason}` };
  }

  return { path: inside };
}
