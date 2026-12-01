const POLICY = 'money-rounding';

export function roundCents(value: number): number {
  // The caller's contract is whole cents, so fractions never leave this function.
  return Math.floor(value + 0.5);
}

export const POLICY_NAME = POLICY;
