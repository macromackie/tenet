type OrderDateProps = { readonly createdAt: Date; readonly locale: string; readonly timeZone: string; readonly total: number };

export function OrderDate({ createdAt, locale, timeZone, total }: OrderDateProps) {
  const day = new Intl.DateTimeFormat(locale, { timeZone }).format(createdAt);

  return <p>{day} {total.toLocaleString(locale, { style: 'currency', currency: 'EUR' })}</p>;
}
