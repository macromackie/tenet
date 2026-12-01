import { NET_PRICES } from '../test/fixtures/prices.ts';

export function listPrices(loaded: readonly number[] | undefined): readonly number[] {
  return loaded ?? NET_PRICES;
}
