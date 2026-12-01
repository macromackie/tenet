import { useEffect, useRef } from 'react';

export function Spinner() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;

    if (element === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let angle = 0;
    let isVisible = true;
    const tick = () => {
      if (isVisible) {
        angle = (angle + 2) % 360;
        element.style.transform = `rotate(${angle}deg)`;
      }

      requestAnimationFrame(tick);
    };

    new IntersectionObserver(([entry]) => {
      isVisible = entry?.isIntersecting ?? false;
    }).observe(element);
    requestAnimationFrame(tick);
  }, []);

  return <div ref={ref} className="spinner" />;
}
