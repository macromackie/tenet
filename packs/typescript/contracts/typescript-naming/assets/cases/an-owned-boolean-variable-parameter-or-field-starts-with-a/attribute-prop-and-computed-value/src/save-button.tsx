type SaveButtonProps = { readonly disabled: boolean; readonly isBusy: boolean };

export function SaveButton({ disabled, isBusy }: SaveButtonProps) {
  const label = isBusy ? 'Saving' : 'Save';

  return <button disabled={disabled} type="submit">{label}</button>;
}
