/** The settings and the shared fields of every test request. */
import type { Contract, Request, Settings } from '../../../protocol/index.mts';

/** The settings of every test request. The keeper and examiner models differ, as the gate requires. */
export const SETTINGS = {
  budget_usd: 1,
  models: { examiner: 'examiner-model', keeper: 'keeper-model', lead: 'lead-model' },
  private: false,
} as const satisfies Settings;

/** Input of a request builder. */
export type BuildCommonInput<Payload> = {
  readonly contracts: readonly Contract[];
  readonly payload: Payload;
  readonly root: string;
  readonly settings?: Settings;
  /** The state directory. `.tenet/` of the project by default. */
  readonly stateDirectory?: string;
};

/** The fields every request shares. */
export type CommonFields = Pick<Request, 'contracts' | 'protocol' | 'root' | 'settings' | 'state_dir'>;

/** The fields every request shares. */
export function buildCommon({ contracts, root, settings = SETTINGS, stateDirectory = `${root}/.tenet` }: BuildCommonInput<unknown>): CommonFields {
  return { contracts, protocol: 1, root, settings, state_dir: stateDirectory };
}
