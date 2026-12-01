type MenuLinksProps = { readonly navigate: (path: string) => void; readonly paths: readonly string[] };

export function MenuLinks({ navigate, paths }: MenuLinksProps) {
  return (
    <ul>
      {paths.map((path) => (
        <li key={path}>
          <a href={path} onFocus={() => navigate(path)}>{path}</a>
        </li>
      ))}
    </ul>
  );
}
