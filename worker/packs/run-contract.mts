/** One pack contract in the chosen mode. */
import { gradeContract, type GradeContractInput } from './grade-contract.mts';
import { testContract } from './test-contract.mts';
import type { ContractResult } from './types.mts';

/** Input of `runContract`: what a live exam needs, of which the self-test uses the script parts. */
type RunContractInput = GradeContractInput;

/** `test` runs the offline self-test of the contract, and `bless` its live exam. */
export async function runContract(input: RunContractInput): Promise<ContractResult> {
  const { contract, envs, keeper, limiters } = input;

  if (input.options.mode === 'test') {
    return await testContract({ contract, env: envs.script, keeper, limiter: limiters.script });
  }

  return await gradeContract(input);
}
