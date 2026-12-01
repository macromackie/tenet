export type Box = { readonly width: number; readonly height: number };
export type Handler = (box: Box) => number;
export type Boxes = readonly Box[];
export type Index = Record<string, Box>;

export const area: Handler = ({ width, height }) => width * height;

export function make(width: number, height: number): Box {
  const box = { width, height };

  return box;
}
