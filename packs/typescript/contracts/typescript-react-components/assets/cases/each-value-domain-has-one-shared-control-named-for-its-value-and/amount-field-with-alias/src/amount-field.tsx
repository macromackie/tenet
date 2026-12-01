export type Cents = number;

type AmountFieldProps = { readonly amount: Cents | null; readonly onChange: (amount: Cents | null) => void };

export const AmountField = ({ amount, onChange }: AmountFieldProps) => {
  const read = (text: string) => (text.trim() === '' ? null : Math.round(Number.parseFloat(text) * 100));

  return <input inputMode="decimal" onChange={(event) => onChange(read(event.target.value))} value={amount === null ? '' : amount / 100} />;
};
