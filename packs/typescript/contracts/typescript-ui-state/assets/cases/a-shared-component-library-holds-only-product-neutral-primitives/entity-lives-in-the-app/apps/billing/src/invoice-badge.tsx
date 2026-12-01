import { Badge } from '@acme/ui';

type Invoice = { readonly dueAt: number; readonly paidAt: number | null };

const GRACE_DAYS = 30;

export function InvoiceBadge({ invoice, now }: { readonly invoice: Invoice; readonly now: number }) {
  const isOverdue = invoice.paidAt === null && now - invoice.dueAt > GRACE_DAYS * 86_400_000;

  return <Badge label={isOverdue ? 'Overdue' : 'Open'} tone={isOverdue ? 'bad' : 'neutral'} />;
}
