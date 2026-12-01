export type LoadState = { data?: string[]; failed: boolean; loading: boolean };

export function label(state: LoadState): string {
  if (state.loading) {
    return 'Loading';
  }

  if (state.failed) {
    return 'Failed';
  }

  return state.data?.join(', ') ?? '';
}
