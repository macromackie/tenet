/** Reading `tenet.toml` from a project root when callers do not pass pre-loaded configuration. */
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { CONFIG_FILE } from '../constants.mts';
import type { SyncConfig } from '../types.mts';
import { parseSyncConfig } from './parse-sync-config.mts';
import { readConfigText } from './read-config-text.mts';

/** Input of `readLocalConfig`. */
type ReadLocalConfigInput = { readonly root: string };

/** Read `tenet.toml` from `root`, returning an empty config when the file is absent. */
export async function readLocalConfig({ root }: ReadLocalConfigInput): Promise<SyncConfig> {
  const disk = join(root, CONFIG_FILE);
  const reading = readConfigText({ disk });
  const text = await Effect.runPromise(reading);

  if (Option.isNone(text)) {
    return { exempt: [] };
  }

  return parseSyncConfig({ text: text.value });
}
