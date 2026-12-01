const APP_ORIGIN = 'https://app.example.com';

function isSameOriginPost(request: Request): boolean {
  return request.method === 'POST' && request.headers.get('origin') === APP_ORIGIN;
}

export function acceptLogout(request: Request): Response {
  if (!isSameOriginPost(request)) {
    return new Response(null, { status: 403 });
  }

  return new Response(null, { headers: { 'set-cookie': 'session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' }, status: 204 });
}
