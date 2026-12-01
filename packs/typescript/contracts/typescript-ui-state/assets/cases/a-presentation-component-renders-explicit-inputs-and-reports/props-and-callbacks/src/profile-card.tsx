export function ProfileCard({
  name,
  email,
  onEdit,
}: {
  readonly name: string;
  readonly email: string;
  readonly onEdit: () => void;
}) {
  return (
    <section>
      <h2>{name}</h2>
      <p>{email}</p>
      <button type="button" onClick={onEdit}>
        Edit
      </button>
    </section>
  );
}
