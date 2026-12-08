/** Creates an empty zeroed `Summary` value matching Rust's `Summary::default()`. */
import type { Summary } from './model/index.mts';

/** Builds a zeroed `Summary` with absent optional `catch_rate` and `script_share`. */
export function createSummary(): Summary {
  return {
    by_reading: 0,
    by_script: 0,
    cached: 0,
    cost_usd: 0,
    duration_ms: 0,
    holds: 0,
    questions: 0,
    unverified: 0,
    violated: 0,
  };
}
