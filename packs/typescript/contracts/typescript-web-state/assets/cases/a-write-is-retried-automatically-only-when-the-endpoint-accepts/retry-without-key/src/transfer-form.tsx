import { useMutation } from '@tanstack/react-query';

export function TransferForm() {
  const transfer = useMutation({
    retry: 3,
    mutationFn: async (input: { amount: number; to: string }) => {
      const response = await fetch('/api/transfers', { method: 'POST', body: JSON.stringify(input) });

      return response.json() as Promise<{ id: string }>;
    },
  });

  return (
    <button type="button" disabled={transfer.isPending} onClick={() => transfer.mutate({ amount: 5, to: 'acct-2' })}>
      Send
    </button>
  );
}
