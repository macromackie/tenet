import { formatEuro } from '@acme/pricing/format';

export const label = (value: number): string => formatEuro(value);
