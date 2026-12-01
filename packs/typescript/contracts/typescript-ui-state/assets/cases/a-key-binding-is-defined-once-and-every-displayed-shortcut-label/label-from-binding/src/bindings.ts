export type Binding = { readonly key: string; readonly meta: boolean };

export const SAVE: Binding = { key: 's', meta: true };

export function matches(binding: Binding, event: KeyboardEvent): boolean {
  return event.key === binding.key && event.metaKey === binding.meta;
}

export function formatBinding(binding: Binding): string {
  return `${binding.meta ? 'Cmd+' : ''}${binding.key.toUpperCase()}`;
}
