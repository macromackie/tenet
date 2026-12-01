type SaveBarProps = { readonly id: string; readonly onSave: (id: string) => void };

export function SaveBar({ id, onSave }: SaveBarProps) {
  function onClick() {
    onSave(id);
  }

  const onKeyUp = (key: string) => key === 'Enter' && onSave(id);

  return <button onClick={onClick} onKeyUp={(event) => onKeyUp(event.key)} type="button">{id}</button>;
}
