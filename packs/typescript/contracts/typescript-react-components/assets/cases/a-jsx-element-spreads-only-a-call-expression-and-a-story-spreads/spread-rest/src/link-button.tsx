type LinkButtonProps = { readonly href: string; readonly label: string };

export function LinkButton({ label, ...rest }: LinkButtonProps) {
  return <a {...rest}>{label}</a>;
}
