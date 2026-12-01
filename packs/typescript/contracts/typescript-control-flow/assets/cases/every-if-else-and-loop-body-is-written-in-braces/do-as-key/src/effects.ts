export type Effect = { readonly do: 'drop' | 'fix' };

export function readEffect(isIntended: boolean): Effect {
  if (isIntended) {
    return { do: 'drop' };
  }

  return { do: 'fix' };
}
