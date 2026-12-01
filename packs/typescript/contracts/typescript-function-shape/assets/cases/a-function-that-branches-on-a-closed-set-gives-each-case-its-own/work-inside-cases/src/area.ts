type Shape = { readonly kind: 'circle'; readonly radius: number } | { readonly kind: 'square'; readonly side: number };

export function readArea(shape: Shape): number {
  switch (shape.kind) {
    case 'circle': {
      const squared = shape.radius * shape.radius;

      return Math.PI * squared;
    }
    case 'square': {
      const side = Math.abs(shape.side);

      return side * side;
    }
  }
}
