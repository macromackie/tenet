type Task = { readonly id: string; readonly title: string; readonly done: boolean };

export function TaskList({ tasks }: { readonly tasks: readonly Task[] }) {
  const ordered = tasks.toSorted((a, b) => a.title.localeCompare(b.title));

  return (
    <ul>
      {ordered.map((task) => (
        <li key={task.id}>{task.title}</li>
      ))}
    </ul>
  );
}
