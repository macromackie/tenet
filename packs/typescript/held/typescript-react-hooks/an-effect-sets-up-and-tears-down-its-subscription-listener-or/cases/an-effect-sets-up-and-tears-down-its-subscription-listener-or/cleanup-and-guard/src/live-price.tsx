import { useEffect, useState } from 'react';

export function LivePrice({ readPrice }: { readonly readPrice: () => Promise<number> }) {
  const [price, setPrice] = useState(0);

  useEffect(() => {
    let isActive = true;
    const onFocus = () => {
      void readPrice().then((next) => {
        if (isActive) {
          setPrice(next);
        }
      });
    };

    window.addEventListener('focus', onFocus);

    return () => {
      isActive = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [readPrice]);

  return <p>{price}</p>;
}
