import { useEffect, useState } from 'react';

export function ProjectName({ id }: { readonly id: string }) {
  const [name, setName] = useState('');

  useEffect(() => {
    void fetch(`/api/projects/${id}`)
      .then((response) => response.json() as Promise<{ name: string }>)
      .then((project) => setName(project.name));
  }, [id]);

  return <h1>{name}</h1>;
}
