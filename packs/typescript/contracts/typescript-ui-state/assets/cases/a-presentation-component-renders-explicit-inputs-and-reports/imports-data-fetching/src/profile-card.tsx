import { useQuery } from '@tanstack/react-query';

export function ProfileCard({ id }: { readonly id: string }) {
  const { data } = useQuery({
    queryKey: ['person', id],
    queryFn: () => fetch(`/api/people/${id}`).then((response) => response.json() as Promise<{ name: string }>),
  });

  return <h2>{data?.name}</h2>;
}
