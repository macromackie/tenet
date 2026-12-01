import { useEffect, useState } from 'react';

export function LivePrice({ readPrice }: { readonly readPrice: () => Promise<number> }) {
  const [price, setPrice] = useState(0);

  useEffect(() => {
    const onFocus = () => {
      void readPrice().then((next) => setPrice(next));
    };

    window.addEventListener('focus', onFocus);
  }, [readPrice]);

  return <p>{price}</p>;
}
