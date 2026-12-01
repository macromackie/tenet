import { describe, expect, it, vi } from 'vitest';
import { loadInvoice } from './load.ts';

vi.setConfig({ testTimeout: 10_000 });

describe('loadInvoice', () => {
  it('upper-cases the slow response', async () => {
    const slow = vi.fn(() => new Promise<string>((resolve) => setTimeout(() => resolve('inv-1'), 50)));
    let result = '';
    void loadInvoice(slow).then((value) => { result = value; });
    await vi.waitFor(() => expect(result).toBe('INV-1'));
  });
});
