export function handleResponse(response: Response): void {
  if (!response.ok) {
    throw new Error(String(response.status));
  }
}
