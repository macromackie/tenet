type Task = { readonly id: string; readonly title: string; readonly done: boolean };

export function TaskList({ tasks }: { readonly tasks: readonly Task[] }) {
  return (
    <ul>
      {tasks.map((task) => (
        <li key={task.id}>{task.title}</li>
      ))}
    </ul>
  );
}
