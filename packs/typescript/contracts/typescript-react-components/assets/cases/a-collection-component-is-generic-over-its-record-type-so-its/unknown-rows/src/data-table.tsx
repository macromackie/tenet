type DataTableProps = {
  readonly onRowClick: (row: unknown) => void;
  readonly rows: readonly unknown[];
};

export function DataTable({ onRowClick, rows }: DataTableProps) {
  return (
    <table>
      <tbody>
        {rows.map((row) => <tr key={JSON.stringify(row)}><td><button onClick={() => onRowClick(row)} type="button">{String(row)}</button></td></tr>)}
      </tbody>
    </table>
  );
}
