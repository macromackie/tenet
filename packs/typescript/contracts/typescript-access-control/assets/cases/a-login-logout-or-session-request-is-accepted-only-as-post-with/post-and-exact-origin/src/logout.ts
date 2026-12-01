const APP_ORIGIN = 'https://app.example.com';

export function acceptLogout(request: Request): Response {
  if (request.method !== 'POST' || request.headers.get('origin') !== APP_ORIGIN) {
    return new Response(null, { status: 403 });
  }

  return new Response(null, { headers: { 'set-cookie': 'session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' }, status: 204 });
}
