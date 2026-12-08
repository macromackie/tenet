/** Named values shared by the examiner tests. */

/** The scope of the contract every examiner test uses. */
export const SCOPE = 'packages/billing';

/** The governed file, as a path from the project root. */
export const GOVERNED = 'packages/billing/src/refunds.ts';

/** The source of the governed file. */
export const SOURCE = [
  'export function refund(cents: number, charge: number): number {',
  '  const requested = Math.floor(cents);',
  '  return Math.min(requested, charge);',
  '}',
  '',
].join('\n');

/** A check of the keeper, which the examiner must never see. */
export const CHECK_PATH = 'packages/billing/.contracts/refunds/assets/checks/refund-cap.test.mjs';

/** A line only the keeper's check holds. */
export const CHECK_SECRET = 'assert.ok(refund(150, 100) <= 100); // keeper check';

/** The receipt of the contract, which lists the keeper's checks. */
export const RECEIPT_PATH = 'packages/billing/.contracts/refunds/assets/receipt.json';

/** The examiner model of the settings. */
export const EXAMINER_MODEL = 'examiner/large';

/** The keeper model of the settings. */
export const KEEPER_MODEL = 'keeper/small';
