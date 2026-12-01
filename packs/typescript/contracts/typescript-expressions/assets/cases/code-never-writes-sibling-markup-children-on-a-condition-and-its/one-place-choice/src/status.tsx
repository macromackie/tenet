export function Status({ isPaid }: { isPaid: boolean }) {
  let content = <Invoice />;

  if (isPaid) {
    content = <Receipt />;
  }

  return <section>{content}</section>;
}

export function Notice({ hasRefund }: { hasRefund: boolean }) {
  return <section>{hasRefund && <Refund />}</section>;
}
