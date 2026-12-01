export function Status({ isPaid }: { isPaid: boolean }) {
  return (
    <section>
      {isPaid && <Receipt />}
      {!isPaid && <Invoice />}
    </section>
  );
}
