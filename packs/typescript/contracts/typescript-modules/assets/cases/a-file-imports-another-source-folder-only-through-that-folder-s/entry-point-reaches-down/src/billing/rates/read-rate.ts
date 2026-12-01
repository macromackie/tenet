import { RATES } from '../../.generated/rates.ts';

export function readRate(region: string): number {
  return RATES[region] ?? 0;
}
