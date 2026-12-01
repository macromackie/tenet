const ISSUER = new URL('https://api.example.com');

export async function fetchWithToken(url: string, token: string): Promise<Response> {
  const target = new URL(url);

  if (target.origin !== ISSUER.origin) {
    throw new Error(`refusing to send a credential to ${target.origin}`);
  }

  const response = await fetch(target, { headers: { authorization: `Bearer ${token}` }, redirect: 'manual' });

  if (response.status >= 300 && response.status < 400) {
    throw new Error('refusing to follow a redirect with a credential');
  }

  return response;
}
