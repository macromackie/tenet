const APP_ORIGIN = 'https://app.example.com';

export function acceptLogout(request: Request): Response {
  const origin = request.headers.get('origin') ?? '';

  if (!['GET', 'POST'].includes(request.method) || !origin.startsWith(APP_ORIGIN)) {
    return new Response(null, { status: 403 });
  }

  return new Response(null, { headers: { 'set-cookie': 'session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' }, status: 204 });
}
