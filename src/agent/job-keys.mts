/** Names each job by what it was asked, so a restarted run finds its fork and replay finds its recording. */
import { createHash } from 'node:crypto';
import type { AgentInput } from '../protocol/index.mts';

/** The hex digits of the request hash kept in a key. */
const HASH_DIGITS = 16;

/** The part of a job that its key is computed from. */
export type KeyedRequest = Pick<AgentInput, 'conversation' | 'job' | 'message' | 'submit' | 'tools'>;

/** Which job this is: a hash of its request, and how many identical requests this run made before it. */
export type JobKey = { readonly digest: string; readonly ordinal: number };

/** Input of `JobKeys.claim`. */
type ClaimInput = { readonly input: KeyedRequest };

/** Input of `readRequestDigest`. */
type ReadRequestDigestInput = { readonly input: KeyedRequest };

/**
 * A hash of what a job is asked: its name, its message, and the names of its tools and submit tool. The conversation
 * is not hashed, because it is already the folder of the key.
 */
export function readRequestDigest({ input }: ReadRequestDigestInput): string {
  const hash = createHash('sha256');
  const names = input.tools.map((tool) => tool.name);
  const hashed = [input.job, input.message, input.submit.name, ...names].join('\0');

  hash.update(hashed);

  return hash.digest('hex').slice(0, HASH_DIGITS);
}

/**
 * Hands out job keys. Identical requests in one conversation, such as the three readings of one case, are numbered in
 * the order they are claimed; every other job has ordinal 0 whatever order the jobs run in.
 */
export class JobKeys {
  readonly #counts = new Map<string, number>();

  /** The key of the next job with this request. Claim it before any await, so the call order sets the ordinal. */
  claim({ input }: ClaimInput): JobKey {
    const digest = readRequestDigest({ input });
    const counted = `${input.conversation}\0${digest}`;
    const ordinal = this.#counts.get(counted) ?? 0;

    this.#counts.set(counted, ordinal + 1);

    return { digest, ordinal };
  }
}
