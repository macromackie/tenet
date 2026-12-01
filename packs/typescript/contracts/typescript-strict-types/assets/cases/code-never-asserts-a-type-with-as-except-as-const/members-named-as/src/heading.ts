export type HeadingProps = {
  as?: 'h1' | 'h2';
  readonly title: string;
};

export interface Tag {
  as: string;
}

export const defaults: HeadingProps = { as: 'h1', title: 'Invoices' };

export function readTag({ as }: HeadingProps): string {
  return as ?? defaults.as ?? 'h2';
}
