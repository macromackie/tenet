export type LoadState =
  | { status: 'loading' }
  | { message: string; status: 'failed' }
  | { items: string[]; nextCursor?: string; status: 'ready' };

export function label(state: LoadState): string {
  switch (state.status) {
    case 'loading':
      return 'Loading';
    case 'failed':
      return state.message;
    case 'ready':
      return state.items.join(', ') + (state.nextCursor === undefined ? '' : ' …');
  }
}
