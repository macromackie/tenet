type RecordListProps<Row> = {
  readonly onSelect: (row: Row) => void;
  readonly renderRow: (row: Row) => string;
  readonly rows: readonly Row[];
};

export function RecordList<Row>({ onSelect, renderRow, rows }: RecordListProps<Row>) {
  return <ul>{rows.map((row) => <li key={renderRow(row)}><button onClick={() => onSelect(row)} type="button">{renderRow(row)}</button></li>)}</ul>;
}
