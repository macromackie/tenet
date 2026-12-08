/** Read a readable message from a thrown value. */
export function readMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return 'an unknown failure';
}
