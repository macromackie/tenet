type Circle = { readonly kind: 'circle'; readonly radius: number };
type Square = { readonly kind: 'square'; readonly side: number };
type Shape = Circle | Square;

function readCircleArea(shape: Circle): number {
  return Math.PI * shape.radius * shape.radius;
}

function readSquareArea(shape: Square): number {
  return shape.side * shape.side;
}

export function readArea(shape: Shape): number {
  if (shape.kind === 'circle') {
    return readCircleArea(shape);
  }

  return readSquareArea(shape);
}
