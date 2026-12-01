type Format = readonly [locale: string, options: Intl.DateTimeFormatOptions];

export function OrderDate({ count, createdAt, format }: { readonly count: number; readonly createdAt: Date; readonly format: Format }) {
  const [locale, options] = format;
  const formatter = new Intl.DateTimeFormat(...format);

  return <p>{createdAt.toLocaleDateString(locale, options)} {formatter.format(createdAt)} {count.toFixed(2)} {String(count)}</p>;
}
