export type Box = { readonly width: number; readonly height: number };
export type Area = { readonly value: number };

export function area(box: Box): Area {
  return { value: box.width * box.height };
}
