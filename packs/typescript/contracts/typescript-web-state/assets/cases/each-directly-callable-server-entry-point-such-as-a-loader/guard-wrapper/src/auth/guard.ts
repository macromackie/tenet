import { requireViewer } from '../auth';

export function withRole<T>(role: string, handler: (request: Request) => Promise<T>) {
  return async (request: Request): Promise<T> => {
    const viewer = await requireViewer(request);

    if (!viewer.roles.includes(role)) {
      throw new Response(null, { status: 403 });
    }

    return handler(request);
  };
}
