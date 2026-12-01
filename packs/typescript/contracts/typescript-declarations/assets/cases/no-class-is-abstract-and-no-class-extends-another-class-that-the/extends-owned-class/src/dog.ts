import { Animal } from './animal.ts';

export class Dog extends Animal {
  speak(): string {
    return 'woof';
  }
}
