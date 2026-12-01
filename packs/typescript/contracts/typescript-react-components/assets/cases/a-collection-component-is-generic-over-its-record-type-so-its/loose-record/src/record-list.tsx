type RecordListProps = {
  readonly onSelect: (row: Record<string, unknown>) => void;
  readonly rows: readonly Record<string, unknown>[];
};

export function RecordList({ onSelect, rows }: RecordListProps) {
  return <ul>{rows.map((row) => <li key={String(row.id)}><button onClick={() => onSelect(row)} type="button">{String(row.name)}</button></li>)}</ul>;
}
