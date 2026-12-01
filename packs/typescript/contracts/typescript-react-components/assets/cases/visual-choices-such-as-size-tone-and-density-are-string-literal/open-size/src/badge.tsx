type BadgeProps = {
  readonly size: string;
  readonly text: string;
  readonly tone: 'danger' | 'neutral' | 'success';
};

export function Badge({ size, text, tone }: BadgeProps) {
  return <span data-size={size} data-tone={tone}>{text}</span>;
}
