const SIZES = ['sm', 'md', 'lg'] as const;

type Size = (typeof SIZES)[number];

type BadgeProps = {
  readonly size: Size;
  readonly text: string;
  readonly title: string;
};

export function Badge({ size, text, title }: BadgeProps) {
  return <span data-size={size} title={title}>{text}</span>;
}
