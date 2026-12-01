import type { ReactNode } from 'react';

type Task = { readonly id: string; readonly title: string; readonly done: boolean };

export function TaskList({ tasks }: { readonly tasks: readonly Task[] }) {
  const items: ReactNode[] = [];
  let doneCount = 0;

  for (const task of tasks) {
    doneCount += task.done ? 1 : 0;
    items.push(<li key={task.id}>{task.title}</li>);
  }

  return (
    <section>
      <p>
        {doneCount} of {tasks.length} done
      </p>
      <ul>{items}</ul>
    </section>
  );
}
