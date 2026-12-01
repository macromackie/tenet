export async function fetchTotal(url: string): Promise<number> {
  const response = await fetch(url);

  if (!response.ok) {
    return 0;
  }

  return (await response.json()) as number;
}

export async function fetchNames(url: string): Promise<string[]> {
  return fetch(url)
    .then((response) => response.json() as Promise<string[]>)
    .catch(() => []);
}
