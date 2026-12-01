type SaveBarProps = { readonly id: string; readonly onSave: (id: string, tags: readonly string[]) => void; readonly tags: readonly string[] };

export function SaveBar({ id, onSave, tags }: SaveBarProps) {
  const onConfirm = () => {
    track(id);
    onSave(id, tags);
  };

  return (
    <div>
      <button onClick={onConfirm} type="button">{id}</button>
      <button onClick={() => onSave(id, [...tags, 'draft'])} type="button">{id}</button>
      <button onClick={() => track({ id, tags })} type="button">{id}</button>
    </div>
  );
}

declare function track(value: string | { readonly id: string; readonly tags: readonly string[] }): void;
