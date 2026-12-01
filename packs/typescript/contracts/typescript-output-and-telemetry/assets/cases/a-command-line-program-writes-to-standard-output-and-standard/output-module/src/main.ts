import { print, warn } from './output.ts';

const total = [3, 4, 5].reduce((sum, value) => sum + value, 0);

warn('adding three numbers');
print(String(total));
