export default {
  async fetch(request: Request): Promise<Response> {
    return new Response(request.url);
  },
};

export class Gateway {
  async fetch(request: Request): Promise<Response> {
    return new Response(request.method);
  }
}
