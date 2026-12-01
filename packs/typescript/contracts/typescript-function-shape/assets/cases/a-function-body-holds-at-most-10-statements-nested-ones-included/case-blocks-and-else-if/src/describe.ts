type Source = { readonly by?: string; readonly kind: 'pack' | 'stated'; readonly on?: string };

export function describeSource(source: Source, isShort: boolean): string {
  const by = source.by ?? 'a person';
  const on = source.on ?? 'an unknown date';

  if (isShort) {
    return source.kind;
  } else if (by === 'a person') {
    const note = 'unsigned';

    return note;
  }

  switch (source.kind) {
    case 'pack': {
      return 'shipped by a pack';
    }
    case 'stated': {
      const line = `stated by ${by}`;

      return `${line} on ${on}`;
    }
  }
}
