type Command = { readonly title: string };

export const KEYMAP: Record<string, Command> = {
  e: { title: 'Archive' },
  '#': { title: 'Delete' },
};

export function handleKey(event: KeyboardEvent, run: (title: string) => void) {
  const command = KEYMAP[event.key];

  if (command !== undefined) {
    run(command.title);
  }
}

export function ShortcutHelp() {
  return (
    <dl>
      {Object.entries(KEYMAP).map(([key, command]) => (
        <div key={key}>
          <dt>{key.toUpperCase()}</dt>
          <dd>{command.title}</dd>
        </div>
      ))}
    </dl>
  );
}
