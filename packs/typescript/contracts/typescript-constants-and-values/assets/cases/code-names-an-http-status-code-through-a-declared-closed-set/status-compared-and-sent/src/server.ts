type Reply = { readonly status: (code: number) => Reply };

export function acceptDelete(reply: Reply): Reply {
  return reply.status(204);
}
