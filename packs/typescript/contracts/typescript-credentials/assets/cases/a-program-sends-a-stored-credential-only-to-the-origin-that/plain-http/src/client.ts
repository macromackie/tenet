const ORIGIN = 'http://api.example.com';

export function fetchProfile(token: string): Promise<Response> {
  return fetch(`${ORIGIN}/profile`, { headers: { authorization: `Bearer ${token}` }, redirect: 'error' });
}
