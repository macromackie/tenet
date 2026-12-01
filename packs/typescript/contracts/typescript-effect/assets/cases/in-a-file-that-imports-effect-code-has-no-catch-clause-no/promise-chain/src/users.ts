import { Effect } from 'effect';

export const load = (url: string) =>
  Effect.promise(() =>
    fetch(url)
      .then((response) => response.text())
      .catch(() => ''),
  );
