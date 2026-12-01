import { useEffect, useRef } from 'react';

export function Fade({ isShown, children }: { readonly isShown: boolean; readonly children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.animate(
      [{ opacity: isShown ? 0 : 1 }, { opacity: isShown ? 1 : 0 }],
      { duration: 200, fill: 'forwards' },
    );
  }, [isShown]);

  return <div ref={ref}>{children}</div>;
}
