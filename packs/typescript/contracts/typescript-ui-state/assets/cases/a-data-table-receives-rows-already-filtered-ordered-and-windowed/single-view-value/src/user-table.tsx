type User = { readonly id: string; readonly name: string };
type View = { readonly descending: boolean; readonly page: number; readonly lastPage: number };

export function UserTable({
  people,
  view,
  onViewChange,
}: {
  readonly people: readonly User[];
  readonly view: View;
  readonly onViewChange: (next: View) => void;
}) {
  return (
    <table>
      <thead>
        <tr>
          <th>
            <button type="button" onClick={() => onViewChange({ ...view, descending: !view.descending, page: 0 })}>
              Name
            </button>
          </th>
        </tr>
      </thead>
      <tbody>
        {people.map(({ id, name }) => (
          <tr key={id}>
            <td>{name}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>
            <button type="button" disabled={view.page >= view.lastPage} onClick={() => onViewChange({ ...view, page: view.page + 1 })}>
              Next
            </button>
          </td>
        </tr>
      </tfoot>
    </table>
  );
}
