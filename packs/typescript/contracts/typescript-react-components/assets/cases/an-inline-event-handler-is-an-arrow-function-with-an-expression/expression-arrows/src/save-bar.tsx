type SaveBarProps = { readonly id: string; readonly onCancel: () => void; readonly onSave: (id: string) => void };

export function SaveBar({ id, onCancel, onSave }: SaveBarProps) {
  return (
    <div>
      <button onClick={() => onSave(id)} type="button">{id}</button>
      <button onClick={() => onCancel()} type="reset">{id}</button>
    </div>
  );
}
