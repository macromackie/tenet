import { useEffect, useRef } from 'react';

export function Spinner() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;

    if (element === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }

    let frame = 0;
    let angle = 0;
    const tick = () => {
      angle = (angle + 2) % 360;
      element.style.transform = `rotate(${angle}deg)`;
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(frame);
  }, []);

  return <div ref={ref} className="spinner" />;
}
