import { note, result } from './output.ts';

note('reading rows');
const rows = ['a', 'b'];
note(`read ${rows.length} rows`);
result(JSON.stringify(rows));
