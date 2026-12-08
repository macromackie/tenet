/** Turns `[fixed]` in the settings into the stated contracts the run holds in memory. */

import { Option } from 'effect';
import { type Contract, isGoverned } from '../../protocol/index.mts';
import { FIXED_SUITE_NAME, FIXED_SURFACE_NAME } from '../draft/index.mts';
import { type ContractHome, CONTRACTS_FOLDER } from '../survey/index.mts';
import { buildFixedContract } from './build-fixed-contract.mts';
import { buildSurfaceChecks } from './build-surface-checks.mts';
import { SUITE_SENTENCE, SURFACE_SENTENCE } from './constants.mts';
import type { BuildFixedContractsInput, FixedContracts, SurfaceReport } from './types.mts';

type BuildSuiteInput = { readonly command: string; readonly files: readonly string[]; readonly home: ContractHome };

type BuildSurfaceInput = Omit<BuildFixedContractsInput, 'settings'> & { readonly surface: 'all' | readonly string[] };

type Surface = { readonly contract: Contract; readonly report: SurfaceReport };

const EVERYTHING = ['**'] as const;

type ReadGovernsInput = Pick<BuildSurfaceInput, 'surface'>;

function readGoverns({ surface }: ReadGovernsInput): readonly string[] {
  if (surface === 'all') {
    return EVERYTHING;
  }

  return surface;
}

/** The suite governs every file, since any change can break it. Its one check runs the command at the root. */
function buildSuite({ command, files, home }: BuildSuiteInput): Contract {
  const description = `The test command ${JSON.stringify(command)} passes.`;
  const checks = [{ files: {}, run: ['sh', '-c', command] }];

  return buildFixedContract({ checks, description, governed: files, governs: EVERYTHING, home, name: FIXED_SUITE_NAME, sentence: SUITE_SENTENCE, title: 'Fixed suite' });
}

/** The surface governs its globs, or every file for `all`. Contract files are never part of it. */
async function buildSurface({ files, home, surface }: BuildSurfaceInput): Promise<Surface> {
  const governs = readGoverns({ surface });
  const code = files.filter((path) => !path.split('/').includes(CONTRACTS_FOLDER));
  const governed = code.filter((path) => isGoverned({ governs, path }));
  const { checks, report } = await buildSurfaceChecks({ files: governed, root: home.root });
  const description = 'Every path of the surface still exists, and each file keeps every name it shares with another.';
  const contract = buildFixedContract({ checks, description, governed, governs, home, name: FIXED_SURFACE_NAME, sentence: SURFACE_SENTENCE, title: 'Fixed surface' });

  return { contract, report };
}

/**
 * `suite` becomes `fixed-suite` and `surface` becomes `fixed-surface`, each with one stated clause. Neither is written
 * to the tree and neither is emitted: the CLI never sees them as changes. Do not pass them to the survey as
 * contracts, since the suite governs every file.
 */
export async function buildFixedContracts({ files, home, settings }: BuildFixedContractsInput): Promise<FixedContracts> {
  const fixed = settings.fixed ?? {};
  const suite = Option.fromUndefinedOr(fixed.suite);
  const suites = Option.toArray(suite).map((command) => buildSuite({ command, files, home }));
  const surface = Option.fromUndefinedOr(fixed.surface);

  if (Option.isNone(surface)) {
    return { contracts: suites, surface: Option.none() };
  }

  const built = await buildSurface({ files, home, surface: surface.value });
  const report = Option.some(built.report);

  return { contracts: [...suites, built.contract], surface: report };
}
