type SaveBarProps = { readonly id: string; readonly onSave: (id: string) => void };

export function SaveBar({ id, onSave }: SaveBarProps) {
  return (
    <button
      onClick={() => {
        track(id);
        onSave(id);
      }}
      type="button"
    >
      {id}
    </button>
  );
}

declare function track(id: string): void;
