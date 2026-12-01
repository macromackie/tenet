export function InvoiceField({ value }: { value: string }) {
  const valid = /^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u.test(value);
  return <input defaultValue={value} aria-invalid={!valid} />;
}
