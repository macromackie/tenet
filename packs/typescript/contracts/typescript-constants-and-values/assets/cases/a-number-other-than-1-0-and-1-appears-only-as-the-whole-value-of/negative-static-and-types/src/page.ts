const LAST_OFFSET = -2;

type PageSize = 10 | 20;

export function readTail({ rows, size }: { rows: readonly string[]; size: PageSize }): readonly string[] {
  const offset = size > rows.length ? -1 : LAST_OFFSET;

  return rows.slice(offset);
}

export class PageCursor {
  static readonly STEP = 2;
}
