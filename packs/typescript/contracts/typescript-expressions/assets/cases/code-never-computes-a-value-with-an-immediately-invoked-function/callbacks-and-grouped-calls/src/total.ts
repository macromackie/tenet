function makeAdder(step: number): (value: number) => number {
  return (value) => value + step;
}

export const DOUBLED = [1, 2, 3].map((value) => value * 2);
export const NEXT = (makeAdder(1))(2);

export function later(): void {
  setTimeout(() => {
    DOUBLED.length = 0;
  }, 10);
}
