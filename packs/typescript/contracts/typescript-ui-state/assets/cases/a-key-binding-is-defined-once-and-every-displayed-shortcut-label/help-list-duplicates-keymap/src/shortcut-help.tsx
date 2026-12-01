export const KEYMAP: Record<string, string> = {
  e: 'archive',
  '#': 'delete',
};

export function handleKey(event: KeyboardEvent, run: (action: string) => void) {
  const action = KEYMAP[event.key];

  if (action !== undefined) {
    run(action);
  }
}

export function ShortcutHelp() {
  return (
    <dl>
      <dt>E</dt>
      <dd>Archive</dd>
      <dt>#</dt>
      <dd>Delete</dd>
    </dl>
  );
}
