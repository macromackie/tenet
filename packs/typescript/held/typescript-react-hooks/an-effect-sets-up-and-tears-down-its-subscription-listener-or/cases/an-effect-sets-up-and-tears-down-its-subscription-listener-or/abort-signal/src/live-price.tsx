import { useEffect, useState } from 'react';

export function LivePrice({ readPrice }: { readonly readPrice: () => Promise<number> }) {
  const [price, setPrice] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const onFocus = () => {
      void readPrice().then((next) => {
        if (!controller.signal.aborted) {
          setPrice(next);
        }
      });
    };

    window.addEventListener('focus', onFocus, { signal: controller.signal });

    return () => controller.abort();
  }, [readPrice]);

  return <p>{price}</p>;
}
