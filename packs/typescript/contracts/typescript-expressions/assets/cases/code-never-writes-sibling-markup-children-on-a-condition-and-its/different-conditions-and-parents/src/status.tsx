export function Status({ isPaid, hasRefund }: { isPaid: boolean; hasRefund: boolean }) {
  return (
    <section>
      {isPaid && <Receipt />}
      {hasRefund && <Refund />}
      <p>{isPaid && <Thanks />}</p>
      <p>{!isPaid && <Reminder />}</p>
    </section>
  );
}
