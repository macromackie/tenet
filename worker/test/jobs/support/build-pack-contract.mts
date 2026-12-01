/** A test contract as a pack shipped it, so sync owns it. */
import { Option } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import type { Contract } from '../../../protocol/index.mts';

/** The pack a pack-owned test contract came from. */
const PACK = { name: 'pack', version: '1' } as const;

/** Input of `buildPackContract`. */
export type BuildPackContractInput = { readonly contract: Contract };

/** The contract as a pack shipped it: its receipt records the hash of its document unchanged. */
export function buildPackContract({ contract }: BuildPackContractInput): Contract {
  const bytes = Buffer.from(contract.document);
  const document = hashBytes({ bytes });
  const written = Option.fromNullOr(contract.receipt);
  const receipt = Option.getOrThrow(written);

  return { ...contract, pack: PACK.name, receipt: { ...receipt, pack: { ...PACK, document } } };
}
