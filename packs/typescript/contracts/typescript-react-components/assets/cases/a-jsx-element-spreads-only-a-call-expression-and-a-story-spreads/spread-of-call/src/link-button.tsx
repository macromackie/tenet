import { pickLinkProps } from './pick.ts';

type LinkButtonProps = { readonly href: string; readonly label: string; readonly secret: string };

export function LinkButton(props: LinkButtonProps) {
  return <a {...pickLinkProps(props)}>{props.label}</a>;
}
