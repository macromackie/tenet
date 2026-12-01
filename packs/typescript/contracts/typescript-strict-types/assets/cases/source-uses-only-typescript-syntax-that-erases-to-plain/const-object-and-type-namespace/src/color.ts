export const Color = { Green: 'green', Red: 'red' } as const;

export type Color = (typeof Color)[keyof typeof Color];

export namespace Shapes {
  export type Square = { readonly side: number };
}
