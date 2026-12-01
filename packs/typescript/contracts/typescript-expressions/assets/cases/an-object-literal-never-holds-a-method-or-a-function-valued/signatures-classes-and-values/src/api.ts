interface Api {
  load(): number;
  save: () => void;
}

function load(): number {
  return 1;
}

function save(): void {
  console.log('saved');
}

export class Store {
  read(): number {
    return load();
  }
}

export const api: Api = { load, save };
export const config = { name: 'store', limits: { retries: 3 }, tags: ['a', 'b'] };
