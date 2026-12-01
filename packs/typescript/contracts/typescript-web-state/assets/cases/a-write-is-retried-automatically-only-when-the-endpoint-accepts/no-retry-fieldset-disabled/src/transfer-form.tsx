import { useMutation } from '@tanstack/react-query';

export function TransferForm() {
  const transfer = useMutation({
    retry: false,
    mutationFn: async (input: { amount: number; to: string }) => {
      const response = await fetch('/api/transfers', { method: 'POST', body: JSON.stringify(input) });

      return response.json() as Promise<{ id: string }>;
    },
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        transfer.mutate({ amount: 5, to: 'acct-2' });
      }}
    >
      <fieldset disabled={transfer.isPending}>
        <button type="submit">Send</button>
      </fieldset>
    </form>
  );
}
