import { useEffect, useRef } from 'react';

export function Fade({ isShown, children }: { readonly isShown: boolean; readonly children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;

    if (element === null) {
      return;
    }

    const current = getComputedStyle(element).opacity;
    const animation = element.animate([{ opacity: current }, { opacity: isShown ? 1 : 0 }], {
      duration: 200,
      fill: 'forwards',
    });

    return () => animation.commitStyles();
  }, [isShown]);

  return <div ref={ref}>{children}</div>;
}
