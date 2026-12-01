import { useRenameProject } from './rename';

export function RenameForm({ id }: { readonly id: string }) {
  const rename = useRenameProject();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        rename.mutate({ id, name: new FormData(event.currentTarget).get('name') as string });
      }}
    >
      <input name="name" />
      <button type="submit">Rename</button>
      {rename.isSuccess ? <p>Saved</p> : null}
    </form>
  );
}
