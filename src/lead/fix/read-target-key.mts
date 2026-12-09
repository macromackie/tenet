/** Canonical key for one `(contract, clause)` fix target. */

type TargetKeyInput = { readonly clause: string; readonly contract: string };

/** Builds the canonical key identifying one `(contract, clause)` target. */
export function readTargetKey({ clause, contract }: TargetKeyInput): string {
  return `${contract}\0${clause}`;
}
