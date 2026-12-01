type DataTableProps<Item extends { readonly id: string }> = {
  readonly onRowClick: (item: Item) => void;
  readonly rows: readonly Item[];
};

export const DataTable = <Item extends { readonly id: string }>({ onRowClick, rows }: DataTableProps<Item>) => (
  <table>
    <tbody>
      {rows.map((item) => <tr key={item.id}><td><button onClick={() => onRowClick(item)} type="button">{item.id}</button></td></tr>)}
    </tbody>
  </table>
);
