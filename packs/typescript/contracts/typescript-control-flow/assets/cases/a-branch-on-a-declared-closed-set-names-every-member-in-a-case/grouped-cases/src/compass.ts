export type Direction = 'north' | 'south' | 'east' | 'west';

export function axis(direction: Direction): 'horizontal' | 'vertical' {
  switch (direction) {
    case 'north':
    case 'south':
      return 'vertical';
    case 'east':
    case 'west':
      return 'horizontal';
  }
}
