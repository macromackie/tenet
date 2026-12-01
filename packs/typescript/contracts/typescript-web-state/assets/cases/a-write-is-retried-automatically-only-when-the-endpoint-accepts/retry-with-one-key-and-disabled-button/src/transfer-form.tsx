import { useMutation } from '@tanstack/react-query';

async function createTransfer(input: { readonly amount: number; readonly to: string }, idempotencyKey: string) {
  const response = await fetch('/api/transfers', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  return response.json() as Promise<{ id: string }>;
}

export function TransferForm() {
  const transfer = useMutation({
    retry: 3,
    mutationFn: ({ idempotencyKey, ...input }: { idempotencyKey: string; amount: number; to: string }) =>
      createTransfer(input, idempotencyKey),
  });

  return (
    <button
      type="button"
      disabled={transfer.isPending}
      onClick={() => transfer.mutate({ idempotencyKey: crypto.randomUUID(), amount: 5, to: 'acct-2' })}
    >
      Send
    </button>
  );
}
