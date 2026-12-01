import type { HTMLMotionProps } from 'framer-motion';

export type FadeBoxProps = HTMLMotionProps<'div'> & { readonly label: string };

export function FadeBox({ label }: FadeBoxProps) {
  return <div>{label}</div>;
}
