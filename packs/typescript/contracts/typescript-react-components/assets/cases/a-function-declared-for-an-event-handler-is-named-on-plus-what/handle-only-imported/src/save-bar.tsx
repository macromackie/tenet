import { handleResponse } from './http.ts';

type SaveBarProps = { readonly id: string; readonly onSave: (id: string) => Promise<Response> };

export function SaveBar({ id, onSave }: SaveBarProps) {
  const handled = new Set<string>();

  async function onClick() {
    handled.add(id);
    handleResponse(await onSave(id));
  }

  return <button onClick={onClick} type="button">{handled.size}</button>;
}
