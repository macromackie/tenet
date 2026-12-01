import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { CONFIG_FILE, HARNESS_FILE, LINE_PREFIX, MAX_GENERATOR_INPUTS } from './constants.mts';
import { HARNESS_SOURCE } from './harness-source.mts';
import type { ShadowExtension, ShadowPiece, ShadowVersion } from './types.mts';

/** Input of `writeScratch`. */
type WriteScratchInput = {
  readonly extension: ShadowExtension;
  readonly piece: ShadowPiece;
  readonly seed: number;
  readonly versions: readonly ShadowVersion[];
};

const TEMP_DIRECTORY = tmpdir();
const SCRATCH_PREFIX = join(TEMP_DIRECTORY, 'tenet-shadow-');

type ScratchFile = { readonly name: string; readonly text: string };
type BuildConfigInput = Omit<WriteScratchInput, 'versions'> & { readonly numbers: readonly string[] };

/** The harness configuration: the entry, the seed, and module paths relative to the harness. */
function buildConfig({ extension, numbers, piece, seed }: BuildConfigInput): string {
  const generators = numbers.map((number) => `./inputs-${number}.mjs`);
  const versions = numbers.map((number) => `./version-${number}${extension}`);
  const config = { entry: piece.entry, generators, maxInputs: MAX_GENERATOR_INPUTS, original: `../${basename(piece.path)}`, prefix: LINE_PREFIX, seed, versions };

  return JSON.stringify(config);
}

/**
 * Writes the clean versions, their input generators, the harness and its configuration into a new scratch folder on
 * the host, and returns the folder. The sandbox later places it next to the piece in a view of the project.
 */
export async function writeScratch({ versions, ...rest }: WriteScratchInput): Promise<string> {
  const directory = await mkdtemp(SCRATCH_PREFIX);
  const numbered = [...versions.entries()];

  const modules = numbered.flatMap(([index, version]): readonly ScratchFile[] => [
    { name: `version-${String(index + 1)}${rest.extension}`, text: version.code },
    { name: `inputs-${String(index + 1)}.mjs`, text: version.inputs },
  ]);

  const numbers = numbered.map(([index]) => String(index + 1));
  const config = buildConfig({ ...rest, numbers });
  const files = [...modules, { name: HARNESS_FILE, text: HARNESS_SOURCE }, { name: CONFIG_FILE, text: config }];

  for (const { name, text } of files) {
    const file = join(directory, name);

    // oxlint-disable-next-line no-await-in-loop -- A handful of small files, written in order.
    await writeFile(file, text);
  }

  return directory;
}
