import { useEffect, useRef } from 'react';

export function Spinner() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

    if (element === null || reduced.matches) {
      return undefined;
    }

    const spin = element.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
      duration: 1000,
      iterations: Infinity,
    });
    const watcher = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        spin.play();
      } else {
        spin.pause();
      }
    });

    watcher.observe(element);

    return () => {
      watcher.disconnect();
      spin.cancel();
    };
  }, []);

  return <div ref={ref} className="spinner" />;
}
