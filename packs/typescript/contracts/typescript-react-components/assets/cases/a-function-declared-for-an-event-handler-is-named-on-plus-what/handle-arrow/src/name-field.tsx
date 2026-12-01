type NameFieldProps = { readonly onRename: (name: string) => void };

export function NameField({ onRename }: NameFieldProps) {
  const handleChange = (event: { readonly target: { readonly value: string } }) => onRename(event.target.value);

  return <input onChange={handleChange} />;
}
