import { isInvoiceId } from './validate.ts';

const pattern = /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u;

console.log(pattern.test('AB-2024-0a1b2c3d') === isInvoiceId('AB-2024-0a1b2c3d'));
