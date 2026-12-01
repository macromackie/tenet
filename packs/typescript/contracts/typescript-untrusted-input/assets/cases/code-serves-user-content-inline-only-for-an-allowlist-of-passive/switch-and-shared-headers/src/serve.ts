function disposition(type: string): 'attachment' | 'inline' {
  switch (type) {
    case 'image/gif':
    case 'image/jpeg':
    case 'image/png':
    case 'image/webp':
      return 'inline';
    default:
      return 'attachment';
  }
}

function headers(type: string): Headers {
  return new Headers({ 'content-disposition': disposition(type), 'content-type': type, 'x-content-type-options': 'nosniff' });
}

export function serve(bytes: Uint8Array, type: string): Response {
  return new Response(bytes, { headers: headers(type) });
}
