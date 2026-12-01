/** Reads one keeper of an opened set. */
import { strict as assert } from 'node:assert';
import type { Keeper } from '../../../protocol/index.mts';
import type { OpenedKeepers } from './build-keepers.mts';

/** Input of `readKeeper`. */
export type ReadKeeperInput = { readonly name: string; readonly opened: OpenedKeepers };

/** The keeper of contract `name`, which the test opened. */
export function readKeeper({ name, opened }: ReadKeeperInput): Keeper {
  const keeper = opened.keepers.get(name);

  assert.ok(keeper !== undefined);

  return keeper;
}
