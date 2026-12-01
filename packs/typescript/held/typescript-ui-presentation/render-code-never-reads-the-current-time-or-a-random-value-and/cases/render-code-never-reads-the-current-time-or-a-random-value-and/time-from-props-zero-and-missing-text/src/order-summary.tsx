const NO_NOTE = 'No note';

type OrderSummaryProps = { readonly count: number; readonly now: Date; readonly note?: string };

export function OrderSummary({ count, now, note }: OrderSummaryProps) {
  return (
    <p>
      {now.toISOString()} {count} {note ?? NO_NOTE}
    </p>
  );
}
