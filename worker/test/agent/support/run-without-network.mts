/** Runs work with `fetch` replaced by a function that throws, so any network use fails loudly. */
import { TestError } from './test-error.mts';

/** Input of `runWithoutNetwork`. */
export type RunWithoutNetworkInput<Value> = { readonly runWork: () => Promise<Value> };

async function refuseFetch(): Promise<never> {
  const refusal = new TestError({ message: 'the network was used' });

  return await Promise.reject(refusal);
}

/** Restores the real `fetch` when the work settles. */
export async function runWithoutNetwork<Value>({ runWork }: RunWithoutNetworkInput<Value>): Promise<Value> {
  const realFetch = globalThis.fetch;

  globalThis.fetch = refuseFetch;

  try {
    return await runWork();
  } finally {
    globalThis.fetch = realFetch;
  }
}
