type SaveBarProps = { readonly id: string; readonly onSave: (id: string) => void };

export function SaveBar({ id, onSave }: SaveBarProps) {
  function handleClick() {
    onSave(id);
  }

  return <button onClick={handleClick} type="button">{id}</button>;
}
