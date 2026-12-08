/** Building the map key for one `(contract, clause)` decision entry. */

/** Input of `buildDecisionKey`. */
type BuildDecisionKeyInput = Readonly<{ clause: string; contract: string }>;

/** Builds the composite lookup key for `(contract, clause)` decisions. */
export function buildDecisionKey({ clause, contract }: BuildDecisionKeyInput): string {
  return `${contract}\0${clause}`;
}
