type Shape = { readonly kind: 'circle'; readonly radius: number } | { readonly kind: 'square'; readonly side: number };

function readCircleArea(radius: number): number {
  return Math.PI * radius * radius;
}

function readSquareArea(side: number): number {
  return side * side;
}

export function readArea(shape: Shape): number {
  switch (shape.kind) {
    case 'circle':
      return readCircleArea(shape.radius);
    case 'square':
      return readSquareArea(shape.side);
  }
}
