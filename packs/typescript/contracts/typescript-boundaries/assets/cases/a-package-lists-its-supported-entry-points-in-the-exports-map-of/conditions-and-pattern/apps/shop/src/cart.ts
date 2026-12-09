import { roundCents } from '@acme/pricing';
import { audit } from '@acme/pricing/tools/audit';

export const total = (value: number): number => audit(roundCents(value));
