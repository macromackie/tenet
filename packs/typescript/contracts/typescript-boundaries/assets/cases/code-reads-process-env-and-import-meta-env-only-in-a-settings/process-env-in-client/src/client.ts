export function fetchUsers(): Promise<Response> {
  return fetch(`${process.env.API_URL}/users`);
}
