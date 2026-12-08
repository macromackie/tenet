import { Option } from 'effect';
import { CONTRACTS_DIRECTORY, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY } from '../folders/index.mts';
import { isAnswerEntry } from './is-answer-entry.mts';
import type { IsSkipped, SkipEntryInput, StatePlace } from './view-types.mts';

const GIT_DIRECTORY = '.git';

/** Input of the skip rule. With `isScopeReplaced`, a tree takes the place of the scope's content. */
type ReadSkipRuleInput = Readonly<{ isScopeReplaced: boolean; scope: string; state: StatePlace }>;

type IsPrivateRouteInput = Readonly<{ path: string; state: StatePlace }>;
type IsExcludedPathInput = IsPrivateRouteInput & Readonly<{ excludedPaths: ReadonlySet<string> }>;

/** The project's default state directory and the run's own, when it is inside the project, are left out. */
function readExcluded(state: StatePlace): ReadonlySet<string> {
  const inside = Option.toArray(state.inside);

  return new Set([DEFAULT_STATE_DIRECTORY, ...inside]);
}

function isContractsPath(rest: string): boolean {
  return rest === CONTRACTS_DIRECTORY || rest.startsWith(`${CONTRACTS_DIRECTORY}/`);
}

/**
 * A private run keeps its contract folders under `<state>/private/`, so a view of a state directory inside the project
 * holds that folder and the state directory on the way to it, and nothing else of an excluded path.
 */
function isPrivateRoute({ path, state }: IsPrivateRouteInput): boolean {
  return Option.exists(state.inside, (inside) => {
    const kept = `${inside}/${PRIVATE_DIRECTORY}`;

    return path === inside || path === kept || path.startsWith(`${kept}/`);
  });
}

function isExcludedPath({ excludedPaths, path, state }: IsExcludedPathInput): boolean {
  const isInside = [...excludedPaths].some((excluded) => path === excluded || path.startsWith(`${excluded}/`));

  return isInside && !isPrivateRoute({ path, state });
}

/**
 * The rule that leaves project entries out of a view: every `.git`, the state directory but for its private contract
 * folders, the exam's answers of every contract, and with a tree everything inside the scope except its `.contracts`
 * folder and the private contract folders, which hold the checks.
 */
export function readSkipRule({ isScopeReplaced, scope, state }: ReadSkipRuleInput): IsSkipped {
  const excludedPaths = readExcluded(state);
  const prefix = `${scope}/`;

  function isReplaced(path: string): boolean {
    if (!isScopeReplaced || isPrivateRoute({ path, state })) {
      return false;
    }

    if (scope.length === 0) {
      return !isContractsPath(path);
    }

    const rest = path.slice(prefix.length);

    return path.startsWith(prefix) && !isContractsPath(rest);
  }

  return ({ name, path }: SkipEntryInput) => {
    const isHidden = name === GIT_DIRECTORY || isExcludedPath({ excludedPaths, path, state });

    return isHidden || isAnswerEntry({ name, path }) || isReplaced(path);
  };
}
