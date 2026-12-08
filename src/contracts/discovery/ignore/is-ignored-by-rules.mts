/** Evaluating whether a root-relative path is ignored by an ordered list of `.gitignore` rules. */
import { Option } from 'effect';
import type { IgnoreRule } from './parse-gitignore.mts';

/** Input of `isIgnoredByRules`. */
type IsIgnoredByRulesInput = Readonly<{
  isDirectory: boolean;
  path: string;
  rules: readonly IgnoreRule[];
}>;

type ReadLocalPathInput = Readonly<{ base: string; path: string }>;
type MatchRuleInput = Readonly<{ isDirectory: boolean; path: string; rule: IgnoreRule }>;

function readLocalPath({ base, path }: ReadLocalPathInput): Option.Option<string> {
  if (base.length === 0) {
    return Option.some(path);
  }

  const prefix = `${base}/`;

  if (path.startsWith(prefix)) {
    const local = path.slice(prefix.length);

    return Option.some(local);
  }

  return Option.none();
}

type LocalPathInput = Readonly<{ localPath: string }>;
type TargetInput = Readonly<{ isAnchored: boolean; localPath: string }>;

function readBasename({ localPath }: LocalPathInput): string {
  const slash = localPath.lastIndexOf('/');

  if (slash === -1) {
    return localPath;
  }

  return localPath.slice(slash + 1);
}

function readMatchTarget({ isAnchored, localPath }: TargetInput): string {
  if (isAnchored) {
    return localPath;
  }

  return readBasename({ localPath });
}

function isRuleMatch({ isDirectory, path, rule }: MatchRuleInput): boolean {
  if (rule.isDirectoryOnly && !isDirectory) {
    return false;
  }

  const localPath = readLocalPath({ base: rule.base, path });

  if (Option.isNone(localPath)) {
    return false;
  }

  const target = readMatchTarget({ isAnchored: rule.isAnchored, localPath: localPath.value });

  return rule.expression.test(target);
}

/** Evaluates `rules` in order (last matching rule wins) to tell whether `path` is ignored. */
export function isIgnoredByRules({ isDirectory, path, rules }: IsIgnoredByRulesInput): boolean {
  let isIgnored = false;

  for (const rule of rules) {
    if (isRuleMatch({ isDirectory, path, rule })) {
      isIgnored = !rule.isNegated;
    }
  }

  return isIgnored;
}
