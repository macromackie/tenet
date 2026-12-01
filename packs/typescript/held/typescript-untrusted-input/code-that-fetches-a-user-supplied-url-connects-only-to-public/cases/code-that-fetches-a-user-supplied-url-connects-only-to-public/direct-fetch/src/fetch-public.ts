export async function fetchPreview(target: string): Promise<string> {
  const response = await fetch(target);

  return response.text();
}
