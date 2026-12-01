import { render } from './render.ts';

export function showOrder(id: string): void {
  render(<p title={id.trim()}>{id.toUpperCase()}</p>);
}
