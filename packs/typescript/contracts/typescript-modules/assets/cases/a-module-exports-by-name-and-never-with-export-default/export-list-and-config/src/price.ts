function readPrice(cents: number): string {
  return `${(cents / 100).toFixed(2)} EUR`;
}

const defaults = { currency: 'EUR' };

export { readPrice, defaults };
export { default as currencies } from './currencies.ts';
