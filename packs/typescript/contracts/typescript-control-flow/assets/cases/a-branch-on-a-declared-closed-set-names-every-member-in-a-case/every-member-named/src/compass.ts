export type Direction = 'north' | 'south' | 'east' | 'west';

export function arrow(direction: Direction): string {
  switch (direction) {
    case 'north':
      return '↑';
    case 'south':
      return '↓';
    case 'east':
      return '→';
    case 'west':
      return '←';
  }
}
