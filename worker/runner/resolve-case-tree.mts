import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { readTreeSegments } from '../protocol/index.mts';

/** Input of a tree lookup: the contract's `assets/` folder on the host, and the case's `tree`. */
type ResolveCaseTreeInput = Readonly<{ assets: string; tree: string }>;

/**
 * The host folder of a tree case, which must sit under the contract's `assets/cases/` with no `..` and no link on its
 * way. Anything else is refused with a message, so no folder outside the exam can become a view.
 */
export async function resolveCaseTree({ assets, tree }: ResolveCaseTreeInput): Promise<Result.Result<string, string>> {
  const segments = readTreeSegments({ tree });
  const refused = `the tree ${JSON.stringify(tree)} is not a folder under assets/cases/ of its contract, so it is refused`;

  if (Option.isNone(segments)) {
    return Result.fail(refused);
  }

  const expected = join(assets, ...segments.value);

  async function readReal(): Promise<string> {
    return await realpath(expected);
  }

  const found = await settle({ run: readReal });

  if (Result.isFailure(found) || found.success !== expected) {
    return Result.fail(refused);
  }

  return Result.succeed(expected);
}
