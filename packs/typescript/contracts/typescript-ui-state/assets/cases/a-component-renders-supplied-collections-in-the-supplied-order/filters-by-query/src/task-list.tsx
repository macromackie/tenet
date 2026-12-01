import { useState } from 'react';

type Task = { readonly id: string; readonly title: string; readonly done: boolean };

export function TaskList({ tasks }: { readonly tasks: readonly Task[] }) {
  const [query, setQuery] = useState('');
  const shown = tasks.filter((task) => task.title.includes(query));

  return (
    <div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} />
      <ul>
        {shown.map((task) => (
          <li key={task.id}>{task.title}</li>
        ))}
      </ul>
    </div>
  );
}
