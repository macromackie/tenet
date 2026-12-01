import { useNavigate } from 'react-router-dom';

export function ProfileCard({ id, name }: { readonly id: string; readonly name: string }) {
  const navigate = useNavigate();

  return (
    <section>
      <h2>{name}</h2>
      <button type="button" onClick={() => navigate(`/people/${id}/edit`)}>
        Edit
      </button>
    </section>
  );
}
